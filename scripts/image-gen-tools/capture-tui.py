# Runs `agentry tui` in a pseudo-terminal of a fixed size and writes the raw bytes it prints to a file.
# Usage: python3 capture-tui.py <out-file> <cols> <rows> <seconds> [keys separated by |]   (cwd = the project folder)
import fcntl, os, pty, select, struct, sys, termios, time
out, cols, rows, secs = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), float(sys.argv[4])
keys = sys.argv[5].encode().decode('unicode_escape').split('|') if len(sys.argv) > 5 else []
pid, fd = pty.fork()
if pid == 0:
    os.environ.update(TERM='xterm-256color', LANG='en_US.UTF-8', COLORTERM='truecolor', FORCE_COLOR='3')
    for k in ('NO_COLOR', 'AGENTRY_ASCII', 'CI'): os.environ.pop(k, None)
    os.execvp('agentry', ['agentry', 'tui'])
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', rows, cols, 0, 0))
data, start, sent = b'', time.time(), 0
while time.time() - start < secs:
    r, _, _ = select.select([fd], [], [], 0.2)
    if r:
        try: data += os.read(fd, 65536)
        except OSError: break
    # One key every half second from halfway, reading in between: an unread terminal stalls the app, which then gets all keys at once.
    if sent < len(keys) and time.time() - start > secs / 2 + sent * 0.5:
        os.write(fd, keys[sent].encode())
        sent += 1
os.kill(pid, 15)
open(out, 'wb').write(data)
print(len(data), 'bytes')
