---
name: start
description: Ensure the game is running. Detects existing instance via MCP port file; only starts new one if needed. Prevents duplicate engine starts in agent environments.
allowed-tools: Bash
---

Ensure the game is running so the user can see their work. This skill checks for an existing game instance via the `.arcane/mcp-port` file and only launches `arcane dev` if needed. Safe to call repeatedly in agent environments (Claude Code, Cursor, etc.) — it will detect and skip duplicate starts.

## When to Use

- The user says "run the game", "start the game", "show me the game", or similar
- You need the game window open for visual verification
- MCP tools return "Game window is not running"

## Steps

### 1. Check for a running instance

```bash
if [ -f .arcane/mcp-port ]; then
  PORT=$(cat .arcane/mcp-port)
  RESP=$(curl -s -m 2 -X POST http://127.0.0.1:${PORT}/ \
    -H "Content-Type: application/json" \
    -d '{"jsonrpc":"2.0","method":"ping","id":0}' 2>/dev/null || true)
  if echo "$RESP" | grep -q '"jsonrpc"'; then
    echo "Game is already running on port ${PORT}."
    exit 0
  fi
fi
```

If the ping succeeds (response contains `"jsonrpc"`), the game is already running — report and stop.

### 2. Start arcane dev in background

If no running instance was found:

```bash
nohup arcane dev src/visual.ts > /dev/null 2>&1 &
```

### 3. Wait for the game to be ready

Poll the port file for up to 15 seconds:

```bash
for i in $(seq 1 30); do
  sleep 0.5
  if [ -f .arcane/mcp-port ]; then
    PORT=$(cat .arcane/mcp-port)
    RESP=$(curl -s -m 2 -X POST http://127.0.0.1:${PORT}/ \
      -H "Content-Type: application/json" \
      -d '{"jsonrpc":"2.0","method":"ping","id":0}' 2>/dev/null || true)
    if echo "$RESP" | grep -q '"jsonrpc"'; then
      echo "Game started successfully on port ${PORT}."
      exit 0
    fi
  fi
done
echo "ERROR: Game did not start within 15 seconds. Likely a TypeScript compilation error."
exit 1
```

### 4. Report to user

- On success: confirm the game window is open and ready
- On failure: tell the user to run `/check` to identify TypeScript errors, then retry `/start`
