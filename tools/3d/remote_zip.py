import io
import time
import urllib.request
import zipfile


class RangeReader(io.RawIOBase):
    def __init__(self, url, chunk=1 << 20):
        self.url = url
        self.chunk = chunk
        self.position = 0
        self.cache = {}
        head = urllib.request.urlopen(urllib.request.Request(url, method='HEAD'), timeout=60)
        self.size = int(head.headers['Content-Length'])

    def seekable(self):
        return True

    def readable(self):
        return True

    def tell(self):
        return self.position

    def seek(self, offset, whence=0):
        base = {0: 0, 1: self.position, 2: self.size}[whence]
        self.position = base + offset
        return self.position

    def fetch(self, start, end):
        for attempt in range(5):
            try:
                request = urllib.request.Request(self.url, headers={'Range': f'bytes={start}-{end - 1}'})
                with urllib.request.urlopen(request, timeout=120) as response:
                    data = response.read()
                if len(data) != end - start:
                    raise IOError(f'expected {end - start} bytes, received {len(data)}')
                return data
            except (OSError, IOError) as error:
                if attempt == 4:
                    raise IOError(f'range {start}-{end} of {self.url} failed: {error}') from error
                time.sleep(2 ** attempt)

    def block(self, index):
        if index not in self.cache:
            start = index * self.chunk
            self.cache[index] = self.fetch(start, min(self.size, start + self.chunk))
            if len(self.cache) > 8:
                self.cache.pop(next(iter(self.cache)))
        return self.cache[index]

    def readinto(self, buffer):
        remaining = min(len(buffer), self.size - self.position)
        written = 0
        while written < remaining:
            index = self.position // self.chunk
            offset = self.position % self.chunk
            piece = self.block(index)[offset:offset + remaining - written]
            buffer[written:written + len(piece)] = piece
            written += len(piece)
            self.position += len(piece)
        return written


def open_remote_zip(url):
    return zipfile.ZipFile(io.BufferedReader(RangeReader(url), 1 << 16))
