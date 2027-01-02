CREATE INDEX mcp_oauth_clients_created ON mcp_oauth_clients (created_at);
CREATE INDEX mcp_oauth_grants_client ON mcp_oauth_grants (client_id);
CREATE INDEX mcp_oauth_grants_expires ON mcp_oauth_grants (expires_at);
CREATE INDEX mcp_oauth_auth_requests_client ON mcp_oauth_auth_requests (client_id);
CREATE INDEX mcp_oauth_codes_expires ON mcp_oauth_codes (expires_at);
