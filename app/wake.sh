#!/bin/sh
# Claude 每轮做完时留在后台等话（Stop 钩子，asyncRewake）。「想到」右栏有话就带着话退出 2，同一个线程马上接着做。
# 不花积分。只管他正开着的线程；一次性的脚本、自动任务立刻放行，不拖住它们。
in=$(cat)
case "$CLAUDE_CODE_ENTRYPOINT" in claude-desktop|cli) ;; *) exit 0 ;; esac
sid=$(printf '%s' "$in" | sed -n 's/.*"session_id"[ ]*:[ ]*"\([0-9a-f-]*\)".*/\1/p' | head -1)
[ -n "$sid" ] || exit 0
mum=$PPID; gran=$(ps -o ppid= -p "$mum" | tr -d ' '); out=$(mktemp) || exit 0
trap 'rm -f "$out"' EXIT
while ps -p "$mum" >/dev/null 2>&1 && ps -p "${gran:-1}" >/dev/null 2>&1; do
  code=$(curl -s -m 58 -o "$out" -w '%{http_code}' -H 'content-type: application/json' -d "{\"sid\":\"$sid\",\"who\":\"$$\"}" "http://127.0.0.1:${XIANGDAO_PORT:-4917}/wait")
  case "$code" in 200) cat "$out" >&2; exit 2 ;; 204) ;; 410) exit 0 ;; *) sleep 5 ;; esac
done
exit 0
