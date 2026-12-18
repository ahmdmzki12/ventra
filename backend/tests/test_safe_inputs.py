import socket
import pytest
from ventra_api.safe_url import UnsafeUrl, check_url_syntax, validate_public_url
from ventra_api.upload_check import validate_upload

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 20
JPG = b"\xff\xd8\xff\xe0" + b"0" * 20


def fake(ip):
    fam = socket.AF_INET6 if ":" in ip else socket.AF_INET
    return lambda host, port, type=0: [(fam, socket.SOCK_STREAM, 6, "", (ip, port))]


@pytest.mark.parametrize("url", ["ftp://a.com", "file:///etc/passwd", "javascript:alert(1)", "http://", "http://u:p@a.com"])
def test_bad_syntax(url):
    with pytest.raises(UnsafeUrl):
        check_url_syntax(url)


@pytest.mark.parametrize("ip", ["127.0.0.1", "10.0.0.5", "192.168.1.1", "169.254.169.254", "172.16.0.9", "0.0.0.0", "::1", "::ffff:127.0.0.1", "fe80::1"])
def test_private_addresses_blocked(ip):
    with pytest.raises(UnsafeUrl):
        validate_public_url("https://example.com/x", resolver=fake(ip))


def test_public_address_allowed():
    assert validate_public_url("https://example.com/x", resolver=fake("93.184.216.34")) == ["93.184.216.34"]


def test_any_private_address_among_several_blocks():
    def mixed(host, port, type=0):
        return [(socket.AF_INET, 1, 6, "", ("93.184.216.34", port)), (socket.AF_INET, 1, 6, "", ("10.0.0.1", port))]
    with pytest.raises(UnsafeUrl):
        validate_public_url("https://example.com", resolver=mixed)


def test_upload_accepts_real_images():
    assert validate_upload("image/png", PNG) == "image/png"
    assert validate_upload("image/jpeg", JPG) == "image/jpeg"


@pytest.mark.parametrize("mime,data", [("image/png", b""), ("image/png", JPG), ("text/html", b"<html>"),
                                         ("image/png", b"<script>alert(1)</script>"), ("image/png", PNG * 1000000)])
def test_upload_rejects_bad_files(mime, data):
    with pytest.raises(ValueError):
        validate_upload(mime, data, max_bytes=1024 * 1024)
