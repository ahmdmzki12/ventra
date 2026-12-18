# UI smoke test (optional, needs Node 18+)
Drives the real web UI in a simulated browser against a live server that uses FAKE AI/search providers.
It checks that pages render, sign-up works, a mission runs to a report, and there are no JavaScript errors.

    cd backend/tests/ui
    npm install jsdom
    python serve_fake.py &        # starts the fake-provider server on port 8765
    node ui_smoke.js
    kill %1
