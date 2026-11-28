"""Claude, through Claude Code and your Claude subscription.

This starts Claude Code in "print" mode: a short, non-interactive session with
no chat window, no tools and no access to your files. Usage counts towards
your Claude plan's limits; the pay-per-use price is recorded only as a guide.

Batches: every Claude Code session has a fixed start-up cost in tokens, so
several jobs share one session, which makes each job much cheaper.
"""

import json
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

from providers.base import Provider, ProviderError, outside_text
from settings import CLAUDE_BATCH_SIZE, NO_WINDOW


def find_claude():
    """Return the path of the Claude Code program, or None if it isn't installed.

    It may be on the PATH (installed on its own), or inside the VS Code
    extension, in which case we take the newest installed version."""
    found = shutil.which("claude")
    if found:
        return found
    extensions = Path.home() / ".vscode" / "extensions"
    candidates = sorted(extensions.glob("anthropic.claude-code-*/resources/native-binary/claude*"))
    return str(candidates[-1]) if candidates else None


SIGN_IN_HINT = ("Claude Code is installed but not signed in. Open it once and sign in with "
                "your Claude account (in a terminal type claude, or open the Claude panel in "
                "VS Code), then try again.")


def explained(problem):
    """Claude Code's own error, or a plain explanation when it just needs a sign-in."""
    text = outside_text(problem, 300)
    lowered = text.lower()
    if "login" in lowered or "logged in" in lowered or "api key" in lowered:
        return SIGN_IN_HINT
    return text


class ClaudeCode(Provider):
    id = "claude"
    label = "Claude, through Claude Code"
    reviewer_prefix = "Claude"
    batch_size = CLAUDE_BATCH_SIZE

    def __init__(self, model=""):
        # "fable", "opus", "sonnet" or "haiku": Claude Code's names for its
        # latest models. "" leaves the choice to Claude Code.
        self.model = model

    def ask(self, system_prompt, prompt, schema):
        """The prompt goes in through standard input rather than the command
        line, because Windows limits a command line to about 32,000 characters."""
        claude = find_claude()
        if claude is None:
            raise ProviderError("Claude Code isn't installed, so jobs can't be scored with Claude.")

        command = [claude, "-p", "--output-format", "json",
                   "--system-prompt", system_prompt,  # replaces Claude Code's long default prompt
                   "--tools", "",                     # no tools: it can only answer
                   "--no-session-persistence",        # don't save this as a chat
                   "--json-schema", json.dumps(schema)]
        if self.model:
            command += ["--model", self.model]
        # Run in an empty temporary folder, so nothing in your files can be picked up.
        started = time.monotonic()
        with tempfile.TemporaryDirectory() as empty_folder:
            finished = subprocess.run(command, input=prompt, capture_output=True, text=True,
                                      encoding="utf-8", timeout=900, cwd=empty_folder,
                                      creationflags=NO_WINDOW)
        if finished.returncode != 0:
            # A sign-in problem can show up on either output, depending on the version.
            problem = explained(f"{finished.stderr} {finished.stdout}")
            raise ProviderError(problem if problem == SIGN_IN_HINT
                                else f"Claude Code stopped with an error: {problem}")

        reply = json.loads(finished.stdout)
        if reply.get("is_error"):
            problem = explained(reply.get("result"))
            raise ProviderError(problem if problem == SIGN_IN_HINT
                                else f"Claude Code reported an error: {problem}")

        usage = reply.get("usage", {})
        models = reply.get("modelUsage", {})
        # The model that did the work is the one that wrote the most.
        model = max(models, key=lambda name: models[name].get("outputTokens", 0)) if models else "Claude"
        return reply.get("structured_output"), {
            "model": model,
            "input_tokens": usage.get("input_tokens", 0),
            "cache_write_tokens": usage.get("cache_creation_input_tokens", 0),
            "cache_read_tokens": usage.get("cache_read_input_tokens", 0),
            "output_tokens": usage.get("output_tokens", 0),
            # What this would cost at pay-per-use prices. On a subscription it is
            # not charged, but counts towards your usage limits.
            "cost_equivalent_usd": round(reply.get("total_cost_usd") or 0, 4),
            "seconds": round(time.monotonic() - started),
        }
