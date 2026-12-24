# Running the website

The website renders pages, serves static files, handles forms and keeps the
browser session cookie. It uses [MyTube API v1](https://github.com/NekoMizus/MyTube/blob/main/docs/api.md)
for all library operations. Only the API host needs the database, media,
download tools and Node.js at runtime.

## Choose a server

Follow the [setup guide](../README.md#setup). Both `python app.py` and
`python -m website.app` start the local development server on port 5000.
Set `MYTUBE_API_URL` on the website host to change the default API.

```sh
MYTUBE_API_URL=https://api.example.com python app.py
```

Supply an HTTPS origin or its `/api/v1` URL. HTTP is allowed on loopback.
The browser only needs access to the website. Its requests to `/api/v1`,
`/media` and `/thumbnails` go through the website, so there is no need to
add it to the API's browser origin allowlist.

If the API goes offline, the website can serve static files and the
[explorer](http://127.0.0.1:5000/api/docs). Library requests return 503.
Check the configured API's `/api/v1/info` from the website host. After
an interrupted write, check the result before submitting it again.

## Sessions and upgrades

The website creates a private key in `website/instance/website.key` on first
start. Keep it across restarts or supply a long random `MYTUBE_WEB_SECRET`
through the environment. Use the same secret for all workers of one website.
Keep it separate from the API signing key. Changing it signs out browsers.

When moving from the combined repository, stop the old website and copy
its private key to the same relative path in this checkout before starting.
Keep its permissions private. If you already supplied a secret, keep using it.
Retain the website origin to preserve local data and this browser’s
[sync choice](browsing.md#sync-across-devices). Sync requires MyTube API 1.3 or later.

For hosting, use the WSGI factory `website.app:create_app()` with concurrent
requests for streams and controls. Use HTTPS and set `MYTUBE_SECURE_COOKIES=1`.
Forward range and conditional headers and allow long streaming responses.
Keep authorization headers, cookies and signed media queries out of logs.
Restrict access until the first admin account is set up.

## Development

[Routes](../website/routes/) translate forms and links into
[HTTP requests](../website/client.py). The [gateway](../website/gateway.py)
handles browser authentication and streams media. [Browser modules](../website/static/client.js)
send same-origin requests. Keep business rules on the API server.

Run the Python tests in the website environment. The JavaScript tests
need Node.js 22+ and use its built-in test runner.

```sh
python -m unittest discover -s tests -v
node --test tests/*.test.js
```

For [integration tests](https://github.com/NekoMizus/MyTube/blob/main/docs/api.md#test-a-client-integration),
use both checkouts. The original website history is in
[MyTube through be070c7](https://github.com/NekoMizus/MyTube/tree/be070c78729e6cde1d0dbddf3b44bc740d091f11/website).
