# MyTube client

![Python 3.10+](https://img.shields.io/badge/Python-3.10%2B-3776AB)
![Flask](https://img.shields.io/badge/Flask-000000)
[![MIT license](https://img.shields.io/badge/license-MIT-green)](LICENSE)

A web client for [MyTube](https://github.com/NekoMizus/MyTube). Browse your
library, watch videos, manage playlists and change server settings. The
client connects to a local or remote MyTube API v1 server.

## Setup

For both services on one machine, run `./start.sh` in the
[backend checkout](https://github.com/NekoMizus/MyTube#setup). It offers
to install and start a tested client version.

To run this checkout independently, install Python 3.10+ and start the
backend first. Then run these commands from this directory.

```sh
python3 -m venv venv
source venv/bin/activate
python -m pip install -r requirements.txt
python app.py
```

Open [Home](http://127.0.0.1:5000/). The default API is
`http://127.0.0.1:5001`. For another server, see
[connection and hosting settings](docs/deployment.md).

On a new library, create the first account locally. It is the permanent
admin. Save the password somewhere safe. Enter a YouTube or Nico video ID
on Home or choose **Create → Add a channel** and paste a URL or @handle.

## Guides

- [Browsing, channels and the player](docs/browsing.md)
- [Playlists](docs/playlists.md)
- [Recommendations and exclusions](docs/recommendations.md)
- [Accounts and permissions](https://github.com/NekoMizus/MyTube/blob/main/docs/accounts.md)
- [Downloads and storage](https://github.com/NekoMizus/MyTube/blob/main/docs/downloads.md)
- [Development and tests](docs/deployment.md#development)
