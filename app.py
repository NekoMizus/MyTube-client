"""Start the MyTube website using the API configured on this host."""

from website.app import create_app


if __name__ == "__main__":
    create_app().run(port=5000)
