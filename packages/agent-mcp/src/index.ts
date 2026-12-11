import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

import { loadConfig } from './config';
import { createTools } from './tools';

// Stdout is the protocol channel: anything else goes to stderr.
async function main() {
  const server = new McpServer({ name: 'propertypro-ops', version: '0.0.1' });

  for (const tool of createTools(loadConfig)) {
    server.registerTool(
      tool.name,
      { description: tool.description, inputSchema: tool.inputSchema },
      async (args) => tool.run(args as Record<string, unknown>),
    );
  }

  await server.connect(new StdioServerTransport());
  console.error('propertypro-ops MCP server running on stdio');
}

main().catch((err: unknown) => {
  console.error('propertypro-ops failed to start:', err instanceof Error ? err.message : 'unknown error');
  process.exit(1);
});
