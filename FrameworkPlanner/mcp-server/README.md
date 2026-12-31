# OceanLuxe CRM MCP Server

Lets AI agents (Telnyx Jordan, Claude, etc.) search leads, look up contacts,
update notes, and create tasks — directly in the CRM.

## Tools

| Tool | What it does |
|---|---|
| `search_leads` | Find leads by name, phone, address |
| `get_lead` | Full lead details by ID |
| `update_lead_notes` | Append AI notes to a lead |
| `search_contacts` | Find buyers/contacts |
| `create_task` | Create follow-up tasks |
| `get_lead_calls` | Recent call history + dispositions |

## Running

```bash
# stdio (Claude Desktop, CLI agents)
CRM_API_KEY=lxrm_... npm start

# SSE (Telnyx AI assistants, web clients)
CRM_API_KEY=lxrm_... PORT=3100 npm run start:sse
```

## Vercel Services deployment

The repo-root `vercel.json` deploys this as the `mcp-server` container
service in the same project as the `crm` service. Public route:
`https://crm.oceanluxe.org/mcp/sse` (health: `/mcp/health`). The
`mcp-server` → `crm` service binding injects `CRM_BASE_URL` with the CRM
service's internal URL — do not set `CRM_BASE_URL` manually on Vercel.
`CRM_API_KEY` and `MCP_AUTH_TOKEN` still must be set as project env vars.

## Connecting to Telnyx AI Assistant

1. Deploy this server somewhere reachable (Vercel Services above, VPS, Railway, etc.)
2. In Telnyx portal → AI Assistants → High-Intent Lead Screener → Tools
3. Add MCP server: `https://crm.oceanluxe.org/mcp/sse` (or `https://your-server/sse` for a direct deploy)
4. Jordan can now call CRM tools mid-conversation:
   - "Let me pull up your property details..." → `get_lead`
   - "I'll have someone follow up..." → `create_task`

## Connecting to Claude Desktop

Add to `claude_desktop_config.json`:
```json
{
  "mcpServers": {
    "oceanluxe-crm": {
      "command": "node",
      "args": ["/path/to/mcp-server/dist/index.js"],
      "env": {
        "CRM_API_KEY": "lxrm_...",
        "CRM_BASE_URL": "https://crm.oceanluxe.org"
      }
    }
  }
}
```

## Auth

Uses a CRM API key (`Bearer lxrm_...`). Create one in CRM → Settings → API Keys.
The key needs lead read/write + task create permissions.
