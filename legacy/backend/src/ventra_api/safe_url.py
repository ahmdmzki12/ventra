"""SSRF protection for user-supplied URLs.
validate_public_url() must be called by the fetcher right before connecting, and the fetcher must connect
to one of the returned (validated) IPs, not re-resolve the hostname (DNS rebinding). Re-validate every redirect."""
import ipaddress
import socket
from urllib.parse import urlsplit


class UnsafeUrl(ValueError):
    pass


def check_url_syntax(url: str) -> str:
    p = urlsplit(url.strip())
    if p.scheme not in ("http", "https"):
        raise UnsafeUrl("only http/https URLs are allowed")
    if not p.hostname:
        raise UnsafeUrl("URL has no host")
    if p.username or p.password:
        raise UnsafeUrl("credentials in URL are not allowed")
    return url.strip()


def _blocked(ip: ipaddress._BaseAddress) -> bool:
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return (ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast
            or ip.is_reserved or ip.is_unspecified)


def validate_public_url(url: str, resolver=socket.getaddrinfo) -> list[str]:
    """Returns the validated IP addresses. Raises UnsafeUrl if any resolved address is non-public."""
    check_url_syntax(url)
    p = urlsplit(url.strip())
    port = p.port or (443 if p.scheme == "https" else 80)
    try:
        infos = resolver(p.hostname, port, type=socket.SOCK_STREAM)
    except OSError as e:
        raise UnsafeUrl(f"host cannot be resolved: {e}") from e
    ips = sorted({i[4][0] for i in infos})
    if not ips:
        raise UnsafeUrl("host resolves to no address")
    for a in ips:
        if _blocked(ipaddress.ip_address(a)):
            raise UnsafeUrl("URL resolves to a non-public address")
    return ips
