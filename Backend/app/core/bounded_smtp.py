import io
import smtplib
import socket
import time
from contextlib import suppress

GOODBYE_SECONDS = 2


class _Reader(io.RawIOBase):
    def __init__(self, link: "_Link") -> None:
        self._link = link

    def readable(self) -> bool:
        return True

    def readinto(self, buffer) -> int:
        return self._link.receive(buffer)


class _Link:
    def __init__(self, sock, client: "Client") -> None:
        self._sock = sock
        self._client = client

    def sendall(self, data) -> None:
        self._sock.settimeout(self._client.remaining())
        self._sock.sendall(data)

    def receive(self, buffer) -> int:
        self._sock.settimeout(self._client.remaining())
        return self._sock.recv_into(buffer)

    def makefile(self, mode: str) -> io.BufferedReader:
        return io.BufferedReader(_Reader(self))

    def close(self) -> None:
        self._sock.close()


class Client(smtplib.SMTP):
    def __init__(self, host: str, port: int, step_seconds: float, sending_seconds: float, reply_seconds: float, local_hostname: str) -> None:
        self._ends = time.monotonic() + sending_seconds
        self._reply_seconds = reply_seconds
        super().__init__(host, port, timeout=step_seconds, local_hostname=local_hostname)

    def remaining(self) -> float:
        left = self._ends - time.monotonic()
        if left <= 0:
            raise TimeoutError("délai total dépassé")
        return min(left, self.timeout)

    def _get_socket(self, host, port, timeout):
        failure = OSError("adresse introuvable")
        for *_, address in socket.getaddrinfo(host, port, type=socket.SOCK_STREAM):
            left = self.remaining()
            try:
                return _Link(socket.create_connection(address[:2], left), self)
            except OSError as error:
                failure = error
        raise failure

    def send(self, data) -> None:
        super().send(data)
        if isinstance(data, bytes):
            self._ends = time.monotonic() + self._reply_seconds

    def __exit__(self, *args) -> None:
        self._ends = time.monotonic() + GOODBYE_SECONDS
        with suppress(smtplib.SMTPException, OSError):
            self.docmd("QUIT")
        self.close()
