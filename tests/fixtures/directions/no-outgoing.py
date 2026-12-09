"""Use real clangd except for the outgoing call hierarchy method."""
import json
import subprocess
import sys
import threading


def read_message(stream):
    length = None
    for header in iter(stream.readline, b""):
        if header in (b"\r\n", b"\n"):
            if length is None:
                raise ValueError("missing LSP Content-Length")
            return json.loads(stream.read(length))
        name, _, value = header.partition(b":")
        if name.lower() == b"content-length":
            length = int(value)
    return None


def write_message(stream, message):
    body = json.dumps(message).encode()
    stream.write(f"Content-Length: {len(body)}\r\n\r\n".encode() + body)
    stream.flush()


def main():
    server = subprocess.Popen(sys.argv[1:], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    stdout_lock = threading.Lock()

    def reply(message):
        with stdout_lock:
            write_message(sys.stdout.buffer, message)

    def relay_server():
        while (message := read_message(server.stdout)) is not None:
            reply(message)

    relay = threading.Thread(target=relay_server, daemon=True)
    relay.start()
    try:
        while (message := read_message(sys.stdin.buffer)) is not None:
            if message.get("method") == "callHierarchy/outgoingCalls":
                reply({
                    "jsonrpc": "2.0",
                    "id": message["id"],
                    "error": {"code": -32601, "message": "Method not found"},
                })
            else:
                write_message(server.stdin, message)
    finally:
        server.stdin.close()
        if server.poll() is None:
            server.terminate()
        server.wait()
        relay.join()


if __name__ == "__main__":
    main()
