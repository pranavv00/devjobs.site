"""Minimal robots.txt evaluation (RFC 9309 with the common `*` / `$` wildcards).

The standard library's parser ignores wildcards, which every source we check uses. Rules: the
group naming our product token wins over `*`; within a group the longest matching path wins and
`Allow` beats `Disallow` on a tie. An unreachable robots.txt is handled by the caller.
"""
# Used only by linkcheck.py for listing pages. Feed requests (http.py) do not consult robots.txt.
import re
from urllib.parse import urlsplit

PRODUCT_TOKEN = "devjobs"


# Rules match from the start of path plus query; `*` is any run of characters and a trailing `$`
# anchors the end.
def _pattern(path):
    anchored = path.endswith("$")
    body = re.escape(path[:-1] if anchored else path).replace(r"\*", ".*")
    return re.compile(body + ("$" if anchored else ""))


class Robots:
    # allow_all / deny_all are set by linkcheck for a missing or unreachable robots.txt.
    def __init__(self, groups=None, crawl_delay=None, allow_all=False, deny_all=False):
        self.rules = groups or []
        self.crawl_delay = crawl_delay
        self.allow_all = allow_all
        self.deny_all = deny_all

    @classmethod
    def parse(cls, text, agent=PRODUCT_TOKEN):
        # A group is one or more consecutive User-agent lines followed by its rules. A User-agent line
        # after a rule starts a new group.
        groups, current, members_open = [], None, False
        for raw in text.splitlines():
            line = raw.split("#", 1)[0].strip()
            if ":" not in line:
                continue
            field, value = (part.strip() for part in line.split(":", 1))
            field = field.lower()
            if field == "user-agent":
                if current is None or not members_open:
                    current = {"agents": [], "rules": [], "delay": None}
                    groups.append(current)
                    members_open = True
                current["agents"].append(value.lower())
            elif field in {"allow", "disallow", "crawl-delay"} and current is not None:
                members_open = False
                if field == "crawl-delay":
                    try:
                        current["delay"] = float(value)
                    except ValueError:
                        pass
                elif value or field == "allow":
                    current["rules"].append((field == "allow", value))
        # A group applies when one of its names is a substring of `agent`, so "dev" matches "devjobs" but
        # "devjobs/2.0" does not. Without such a group, the `*` groups apply. Rules of all applying groups
        # are combined and the largest Crawl-delay wins. Empty Allow/Disallow values are ignored.
        agent = agent.lower()
        chosen = [g for g in groups if any(a != "*" and a in agent for a in g["agents"])]
        if not chosen:
            chosen = [g for g in groups if "*" in g["agents"]]
        rules = [rule for group in chosen for rule in group["rules"] if rule[1]]
        delays = [group["delay"] for group in chosen if group["delay"] is not None]
        return cls([(allow, path, _pattern(path)) for allow, path in rules], max(delays) if delays else None)

    def allowed(self, url):
        if self.deny_all:
            return False
        if self.allow_all:
            return True
        parts = urlsplit(url)
        target = (parts.path or "/") + (f"?{parts.query}" if parts.query else "")
        best = None
        for allow, path, pattern in self.rules:
            if pattern.match(target):
                length = len(path)
                if best is None or length > best[0] or (length == best[0] and allow):
                    best = (length, allow)
        # No matching rule means allowed.
        return True if best is None else best[1]
