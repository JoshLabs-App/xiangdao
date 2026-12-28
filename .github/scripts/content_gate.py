#!/usr/bin/env python3
"""Content gate: this public repo is code + empty structure only.

Fails if copyrighted content (B-class: lesson/scripture text, BGM/music
tracks, sprite/art packs), credentials, or oversized binaries are committed.
Secrets are additionally scanned by gitleaks in the same workflow.
"""
import os, sys

FORBIDDEN_EXT = {".mp3", ".mp4", ".m4a", ".wav", ".flac", ".ogg", ".mov",
                 ".keystore", ".jks", ".p12", ".pem", ".key",
                 ".db", ".sqlite", ".sqlite3"}
FORBIDDEN_NAMES = {"google-services.json", "GoogleService-Info.plist", ".npmrc"}
FORBIDDEN_PREFIXES = []
README_ONLY_PREFIXES = []
FORBIDDEN_PATHS = ['app/agents.json', 'app/sources.json']
MAX_BYTES = 5 * 1024 * 1024
SKIP_DIRS = {".git", "node_modules"}

def main():
    bad = []
    for root, dirs, files in os.walk("."):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
        for f in files:
            p = os.path.relpath(os.path.join(root, f), ".").replace(os.sep, "/")
            if os.path.splitext(f)[1].lower() in FORBIDDEN_EXT:
                bad.append(f"{p}: forbidden media/credential/database extension")
            if f in FORBIDDEN_NAMES or f.startswith("id_rsa"):
                bad.append(f"{p}: forbidden credential file")
            if f.startswith(".env") and f != ".env.example":
                bad.append(f"{p}: env file (only .env.example placeholders allowed)")
            if p in FORBIDDEN_PATHS:
                bad.append(f"{p}: local/private config, commit the .example version instead")
            for pre in FORBIDDEN_PREFIXES:
                if p.startswith(pre) and not (pre in README_ONLY_PREFIXES and f == "README.md"):
                    bad.append(f"{p}: content directory must stay empty (README only) in the public repo")
            if os.path.getsize(os.path.join(root, f)) > MAX_BYTES:
                bad.append(f"{p}: larger than {MAX_BYTES // 1024 // 1024}MB, media/content belongs outside the repo")
    if bad:
        print("CONTENT GATE FAILED:")
        print("\n".join(sorted(set(bad))))
        return 1
    print("content gate ok: no B-class content, credentials, or oversized files")
    return 0

if __name__ == "__main__":
    sys.exit(main())
