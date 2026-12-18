"""Stricter email validation for registration: syntax + "can this domain receive mail?" (DNS MX, else A/AAAA).
The DNS lookup is stdlib-only (a tiny UDP DNS client against the system resolver). If DNS cannot be reached the
address is *allowed* (verification by link still proves it works); we only reject definite failures."""
import os
import random
import re
import socket
import struct

LOCAL = re.compile(r"^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$")
LABEL = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$")
# throwaway inbox services (a short, common list; extend as needed)
DISPOSABLE = {"mailinator.com", "guerrillamail.com", "10minutemail.com", "tempmail.com", "temp-mail.org", "yopmail.com", "trashmail.com",
              "sharklasers.com", "getnada.com", "dispostable.com", "maildrop.cc", "fakeinbox.com", "throwawaymail.com", "mohmal.com"}
TYPO = {"gmial.com": "gmail.com", "gmai.com": "gmail.com", "gmail.co": "gmail.com", "gmal.com": "gmail.com", "gamil.com": "gmail.com",
        "gnail.com": "gmail.com", "gmail.con": "gmail.com", "yahoo.co": "yahoo.com", "yaho.com": "yahoo.com", "hotmal.com": "hotmail.com",
        "outlok.com": "outlook.com", "icloud.co": "icloud.com"}


class EmailRejected(Exception):
    def __init__(self, message, code="INVALID_EMAIL"):
        super().__init__(message)
        self.code = code


def check_syntax(email: str) -> str:
    e = (email or "").strip().lower()
    if len(e) > 254 or e.count("@") != 1:
        raise EmailRejected("Format email tidak valid.")
    local, domain = e.split("@")
    if not local or len(local) > 64 or not LOCAL.match(local):
        raise EmailRejected("Format email tidak valid.")
    labels = domain.split(".")
    if len(labels) < 2 or not all(LABEL.match(x) for x in labels) or not re.match(r"^[a-z]{2,63}$", labels[-1]):
        raise EmailRejected("Domain email tidak valid.")
    if domain in TYPO:
        raise EmailRejected(f"Mungkin maksud Anda @{TYPO[domain]}?", "EMAIL_TYPO")
    if domain in DISPOSABLE or domain.endswith((".invalid", ".test", ".example", ".localhost")):
        raise EmailRejected("Gunakan alamat email pribadi atau kantor, bukan email sementara.", "EMAIL_DISPOSABLE")
    return e


def _nameservers():
    out = []
    try:
        with open("/etc/resolv.conf") as f:
            for line in f:
                p = line.split()
                if len(p) >= 2 and p[0] == "nameserver" and ":" not in p[1]:
                    out.append(p[1])
    except OSError:
        pass
    return out[:2]


def _skip_name(buf, i):
    while True:
        n = buf[i]
        if n == 0:
            return i + 1
        if n & 0xC0 == 0xC0:
            return i + 2
        i += n + 1


def _read_name(buf, i, depth=0):
    labels = []
    while depth < 20:
        n = buf[i]
        if n == 0:
            break
        if n & 0xC0 == 0xC0:
            ptr = struct.unpack(">H", buf[i:i + 2])[0] & 0x3FFF
            labels.append(_read_name(buf, ptr, depth + 1))
            break
        labels.append(buf[i + 1:i + 1 + n].decode("ascii", "replace"))
        i += n + 1
    return ".".join(x for x in labels if x)


def query_mx(domain, timeout=2.0):
    """Returns ('ok'|'nxdomain'|'nomx'|'nullmx'|'error', [mx hosts])."""
    servers = _nameservers()
    if not servers:
        return "error", []
    qid = random.randint(0, 0xFFFF)
    q = struct.pack(">HHHHHH", qid, 0x0100, 1, 0, 0, 0) + b"".join(bytes([len(x)]) + x.encode() for x in domain.split(".")) + b"\0" + struct.pack(">HH", 15, 1)
    for ns in servers:
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
                sock.settimeout(timeout)
                sock.sendto(q, (ns, 53))
                buf, _ = sock.recvfrom(4096)
            rid, flags, qd, an = struct.unpack(">HHHH", buf[:8])
            if rid != qid:
                continue
            rcode = flags & 0xF
            if rcode == 3:
                return "nxdomain", []
            if rcode != 0:
                continue
            i = 12
            for _ in range(qd):
                i = _skip_name(buf, i) + 4
            hosts = []
            for _ in range(an):
                i = _skip_name(buf, i)
                rtype, _cls, _ttl, rdlen = struct.unpack(">HHIH", buf[i:i + 10])
                i += 10
                if rtype == 15:
                    pref = struct.unpack(">H", buf[i:i + 2])[0]
                    hosts.append((pref, _read_name(buf, i + 2)))
                i += rdlen
            if any(h == "" for _, h in hosts):          # RFC 7505 "null MX": domain does not accept mail
                return "nullmx", []
            return ("ok", [h for _, h in sorted(hosts)]) if hosts else ("nomx", [])
        except (OSError, struct.error, IndexError):
            continue
    return "error", []


def check_deliverable(email: str) -> None:
    domain = email.split("@")[1]
    status, _ = query_mx(domain)
    if status in ("nxdomain", "nullmx"):
        raise EmailRejected("Domain email ini tidak bisa menerima email. Periksa lagi alamatnya.", "EMAIL_UNDELIVERABLE")
    if status == "nomx":                                  # no MX: mail falls back to the A/AAAA record
        try:
            socket.getaddrinfo(domain, 25)
        except OSError:
            raise EmailRejected("Domain email ini tidak bisa menerima email. Periksa lagi alamatnya.", "EMAIL_UNDELIVERABLE")


def validate_email(email: str, dns: bool = True) -> str:
    e = check_syntax(email)
    if dns and os.environ.get("VENTRA_OFFLINE") != "1":
        check_deliverable(e)
    return e
