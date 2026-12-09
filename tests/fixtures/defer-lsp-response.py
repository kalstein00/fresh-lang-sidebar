"""Hold a real clangd response for the requested method and source file."""
import pathlib
import runpy
import subprocess
import sys
import threading
import time

framing = runpy.run_path(str(pathlib.Path(__file__).parent / "directions" / "no-outgoing.py"))
read_message = framing["read_message"]
write_message = framing["write_message"]


def main():
    gate, method, source = sys.argv[1:4]
    with subprocess.Popen(sys.argv[4:], stdin=subprocess.PIPE, stdout=subprocess.PIPE) as server:
        stdout_lock = threading.Lock()
        held_ids = set()

        def reply(message):
            with stdout_lock:
                write_message(sys.stdout.buffer, message)

        def hold(message):
            pathlib.Path(gate + ".held").touch()
            for _ in range(300):
                if pathlib.Path(gate + ".release").exists():
                    break
                time.sleep(.1)
            reply(message)
            pathlib.Path(gate + ".sent").touch()

        def relay_server():
            while (message := read_message(server.stdout)) is not None:
                if message.get("id") in held_ids and "method" not in message:
                    held_ids.discard(message["id"])
                    threading.Thread(target=hold, args=(message,), daemon=True).start()
                else:
                    reply(message)

        relay = threading.Thread(target=relay_server, daemon=True)
        relay.start()
        try:
            while (message := read_message(sys.stdin.buffer)) is not None:
                if message.get("method") == method:
                    uri = message["params"]["textDocument"]["uri"]
                    if uri.endswith("/" + source):
                        held_ids.add(message["id"])
                write_message(server.stdin, message)
        finally:
            server.stdin.close()
            if server.poll() is None:
                server.terminate()
            server.wait()
            relay.join()


if __name__ == "__main__":
    main()
