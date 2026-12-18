"""Upload validation by magic bytes (never trust the declared MIME type or file extension).
EXIF stripping and private storage happen in the storage layer (not implemented here)."""
ALLOWED_MIME = {"image/png", "image/jpeg", "image/webp"}


def sniff_image(data: bytes):
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def validate_upload(declared_mime: str, data: bytes, max_bytes: int = 8 * 1024 * 1024) -> str:
    if not data:
        raise ValueError("empty file")
    if len(data) > max_bytes:
        raise ValueError("file too large")
    real = sniff_image(data)
    if real is None or real not in ALLOWED_MIME:
        raise ValueError("unsupported file type")
    if declared_mime != real:
        raise ValueError("declared type does not match file content")
    return real
