"""Saving a data file safely: all or nothing, and without tripping over a reader.

All or nothing: the new contents go to a temporary file, which then takes the
old file's place in one step. If the app stops halfway (closing the window ends
it at once), the old file is still whole.

Without tripping over a reader: on Windows that last step is refused ("Access
is denied") while anything else has the old file open, even just to read it.
That happens when the page asks for the jobs while an update is saving them, or
when Windows' virus scanner looks at the file. Such a moment is over in a
fraction of a second, so the step is tried again for up to about two seconds
before giving up.
"""

import json
import os
import time

TRIES = 20
PAUSE_SECONDS = 0.1


def save_json(path, data, indent=2):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + ".saving")
    temporary.write_text(json.dumps(data, indent=indent, ensure_ascii=False), encoding="utf-8")
    for attempt in range(TRIES):
        try:
            os.replace(temporary, path)
            return
        except PermissionError:
            if attempt == TRIES - 1:
                raise
            time.sleep(PAUSE_SECONDS)
