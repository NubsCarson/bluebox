// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"; spec/cloud/money.md, "Story: Pay first, then use"
const BEARER_SECURITY = [{ bearerAuth: [] }];

const ERROR_SCHEMA = {
  type: "object",
  required: ["error", "message"],
  properties: {
    error: { type: "string", example: "SIGN_IN" },
    message: { type: "string", example: "Sign in first." },
  },
};

const CALL_SCHEMA = {
  type: "object",
  required: ["id", "direction", "carrier", "from", "to", "status", "seconds", "charged_micros", "result", "turns"],
  properties: {
    id: { type: "string", example: "call_01j9x7f4k2" },
    direction: { type: "string", enum: ["outbound", "inbound"] },
    carrier: { type: "string", enum: ["telnyx", "twilio"] },
    from: { type: "string", example: "+14155550100" },
    to: { type: "string", example: "+14155550199" },
    caller_name: { type: "string", example: "Alex" },
    task: { type: "string", example: "Ask for a table for 4 on Friday at 7pm." },
    voice: { type: "string", example: "ready" },
    status: { type: "string", enum: ["starting", "ringing", "talking", "done", "failed"] },
    seconds: { type: "integer", minimum: 0 },
    max_seconds: { type: "integer", minimum: 60 },
    charged_micros: { type: "integer", minimum: 0 },
    reserved_micros: { type: "integer", minimum: 0 },
    broke: { type: "boolean" },
    result: { type: "string" },
    created_at: { type: "integer" },
    ended_at: { type: ["integer", "null"] },
    turns: {
      type: "array",
      items: {
        type: "object",
        required: ["who", "words"],
        properties: {
          who: { type: "string", enum: ["bluebox", "them", "dtmf"] },
          words: { type: "string" },
        },
      },
    },
  },
};

const NUMBER_SCHEMA = {
  type: "object",
  required: ["id", "e164", "kind", "carrier", "monthlyCents", "status", "inboundEnabled", "outboundEnabled", "isDefault"],
  properties: {
    id: { type: "string", example: "num_01j9x7f4k2" },
    e164: { type: "string", example: "+14155550100" },
    kind: { type: "string", enum: ["verified_caller_id", "dedicated_bluebox"] },
    carrier: { type: "string", enum: ["telnyx", "twilio"] },
    monthlyCents: { type: "integer", example: 115, description: "Monthly cost in cents ($1.15 on Twilio, $1.00 on Telnyx)" },
    status: { type: "string", enum: ["pending", "active", "releasing", "released"] },
    inboundEnabled: { type: "boolean" },
    outboundEnabled: { type: "boolean" },
    isDefault: { type: "boolean" },
  },
};

const ERROR_RESPONSE = { content: { "application/json": { schema: ERROR_SCHEMA } } };

const SYSTEM_AND_VOICE_PATHS: Readonly<Record<string, unknown>> = {
  "/v1/health": {
    get: {
      operationId: "getHealth",
      summary: "Check live Bluebox Cloud capabilities",
      tags: ["System"],
      responses: {
        "200": {
          description: "Live service capability snapshot",
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["ok", "service", "api_version", "capabilities", "endpoints"],
                properties: {
                  ok: { type: "boolean" },
                  service: { type: "string" },
                  api_version: { type: "string" },
                  capabilities: { type: "object" },
                  endpoints: { type: "object" },
                },
              },
            },
          },
        },
      },
    },
  },
  "/v1/left": {
    get: {
      operationId: "getBalance",
      summary: "Check remaining balance, active plan, and free-call eligibility",
      tags: ["Account"],
      security: BEARER_SECURITY,
      responses: {
        "200": {
          description: "Current wallet balance and plan status",
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["left_micros", "plan", "paid_until", "ending", "on_sale"],
                properties: {
                  left_micros: { type: "integer", example: 9990000 },
                  plan: { type: ["string", "null"], example: "Bluebox" },
                  paid_until: { type: ["integer", "null"] },
                  ending: { type: "boolean" },
                  email: { type: ["string", "null"] },
                  on_sale: { type: "boolean" },
                  free_call: { type: ["object", "null"] },
                },
              },
            },
          },
        },
        "401": { description: "Invalid or missing Bearer key", ...ERROR_RESPONSE },
      },
    },
  },
  "/v1/voices": {
    get: {
      operationId: "listVoices",
      summary: "List ready voices and your own cloned voices",
      tags: ["Voice"],
      security: BEARER_SECURITY,
      responses: {
        "200": {
          description: "Voices available to this API key",
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["data"],
                properties: {
                  data: {
                    type: "array",
                    items: {
                      type: "object",
                      required: ["id", "name", "kind"],
                      properties: {
                        id: { type: "string" },
                        name: { type: "string" },
                        kind: { type: "string", enum: ["ready", "own"] },
                        line: { type: "string" },
                        language: { type: "string" },
                        created_at: { type: "integer" },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        "401": { description: "Invalid API key", ...ERROR_RESPONSE },
      },
    },
  },
  "/v1/audio/speech": {
    post: {
      operationId: "createSpeech",
      summary: "Synthesize speech (OpenAI-compatible TTS)",
      tags: ["Voice"],
      security: BEARER_SECURITY,
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["input"],
              properties: {
                input: { type: "string", example: "Hi, calling to confirm Thursday at 2pm." },
                voice: { type: "string", example: "ready_skylar" },
                response_format: { type: "string", enum: ["wav", "pcm"], default: "wav" },
              },
            },
          },
        },
      },
      responses: {
        "200": { description: "Audio bytes (`audio/wav` or raw 24kHz `pcm_s16le`)" },
        "401": { description: "Invalid API key", ...ERROR_RESPONSE },
        "402": { description: "Insufficient balance or inactive plan", ...ERROR_RESPONSE },
      },
    },
  },
  "/tts/bytes": {
    post: {
      operationId: "createSpeechCartesia",
      summary: "Synthesize speech (Cartesia-compatible byte stream)",
      tags: ["Voice"],
      security: BEARER_SECURITY,
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["transcript", "voice", "output_format"],
              properties: {
                transcript: { type: "string", example: "Hi, calling to confirm Thursday at 2pm." },
                voice: { type: "object", required: ["id"], properties: { id: { type: "string" } } },
                output_format: {
                  type: "object",
                  required: ["container", "encoding", "sample_rate"],
                  properties: {
                    container: { type: "string", enum: ["raw", "wav"] },
                    encoding: { type: "string", enum: ["pcm_s16le"] },
                    sample_rate: { type: "integer", enum: [24000] },
                  },
                },
              },
            },
          },
        },
      },
      responses: {
        "200": { description: "Audio byte stream" },
        "401": { description: "Invalid API key", ...ERROR_RESPONSE },
      },
    },
  },
  "/v1/audio/transcriptions": {
    post: {
      operationId: "createTranscription",
      summary: "Transcribe a 16-bit WAV audio clip",
      tags: ["Speech"],
      security: BEARER_SECURITY,
      requestBody: {
        required: true,
        content: {
          "multipart/form-data": {
            schema: {
              type: "object",
              required: ["file"],
              properties: {
                file: { type: "string", format: "binary" },
                response_format: { type: "string", enum: ["json", "text"], default: "json" },
                language: { type: "string", example: "en" },
              },
            },
          },
        },
      },
      responses: {
        "200": {
          description: "Transcribed text",
          content: { "application/json": { schema: { type: "object", properties: { text: { type: "string" } } } } },
        },
        "401": { description: "Invalid API key", ...ERROR_RESPONSE },
      },
    },
  },
  "/v1/chat/completions": {
    post: {
      operationId: "createChatCompletion",
      summary: "Run Bluebox's low-latency call brain (OpenAI-compatible)",
      tags: ["Brain"],
      security: BEARER_SECURITY,
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["messages"],
              properties: {
                model: { type: "string", example: "bluebox-brain" },
                messages: {
                  type: "array",
                  items: {
                    type: "object",
                    required: ["role", "content"],
                    properties: {
                      role: { type: "string", enum: ["system", "user", "assistant"] },
                      content: { type: "string" },
                    },
                  },
                },
                stream: { type: "boolean", default: false },
              },
            },
          },
        },
      },
      responses: {
        "200": { description: "Chat completion JSON or SSE stream" },
        "401": { description: "Invalid API key", ...ERROR_RESPONSE },
      },
    },
  },
  "/v1/find": {
    post: {
      operationId: "findBusinessNumber",
      summary: "Look up a US business phone number",
      tags: ["Calls"],
      security: BEARER_SECURITY,
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["words"],
              properties: {
                words: { type: "string", example: "Luigi's Italian Restaurant" },
                place: { type: "string", example: "Dayton, OH" },
                area: { type: "string", example: "937" },
              },
            },
          },
        },
      },
      responses: {
        "200": { description: "Matching business phone numbers" },
        "401": { description: "Invalid API key", ...ERROR_RESPONSE },
        "503": { description: "Place directory not currently enabled", ...ERROR_RESPONSE },
      },
    },
  },
};

const CALL_AND_NUMBER_PATHS: Readonly<Record<string, unknown>> = {
  "/v1/calls": {
    get: {
      operationId: "listCalls",
      summary: "List recent Cloud Phone calls and active concurrency summary",
      tags: ["Calls"],
      security: BEARER_SECURITY,
      responses: {
        "200": {
          description: "Call list and summary",
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["open", "summary", "calls"],
                properties: {
                  open: { type: "boolean" },
                  summary: { type: "object" },
                  calls: { type: "array", items: { $ref: "#/components/schemas/CloudCall" } },
                },
              },
            },
          },
        },
        "401": { description: "Unauthorized", ...ERROR_RESPONSE },
        "503": { description: "Cloud Phone disabled", ...ERROR_RESPONSE },
      },
    },
    post: {
      operationId: "startCall",
      summary: "Place an outbound Cloud Phone call (no recording, $0 on our-side failure)",
      tags: ["Calls"],
      security: BEARER_SECURITY,
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["to", "task"],
              properties: {
                to: { type: "string", example: "+14155550199", description: "US E.164 phone number (1 call at a time, paid plan required)" },
                task: { type: "string", example: "Book a table for 4 on Friday at 7pm." },
                caller_name: { type: "string", example: "Alex" },
                voice: { type: "string", example: "ready_skylar" },
                from: { type: "string", example: "+14155550100" },
                max_seconds: { type: "integer", minimum: 60, maximum: 600, default: 600 },
                carrier: { type: "string", enum: ["telnyx", "twilio"] },
              },
            },
          },
        },
      },
      responses: {
        "201": {
          description: "Call started",
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["id", "callId", "status", "direction", "carrier", "from", "to"],
                properties: {
                  id: { type: "string" },
                  callId: { type: "string" },
                  status: { type: "string", example: "ringing" },
                  direction: { type: "string", example: "outbound" },
                  carrier: { type: "string", enum: ["telnyx", "twilio"] },
                  carrierCallId: { type: "string" },
                  from: { type: "string" },
                  fromNumber: { type: "string" },
                  to: { type: "string" },
                  toNumber: { type: "string" },
                },
              },
            },
          },
        },
        "400": { description: "Invalid phone number or request", ...ERROR_RESPONSE },
        "401": { description: "Unauthorized", ...ERROR_RESPONSE },
        "402": { description: "Insufficient balance", ...ERROR_RESPONSE },
        "429": { description: "Anti-spam rate limit reached", ...ERROR_RESPONSE },
        "503": { description: "Cloud Phone disabled", ...ERROR_RESPONSE },
      },
    },
  },
  "/v1/calls/{id}": {
    get: {
      operationId: "getCall",
      summary: "Get live status, result summary, and transcript turns for a call",
      tags: ["Calls"],
      security: BEARER_SECURITY,
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      responses: {
        "200": { description: "Call record", content: { "application/json": { schema: { $ref: "#/components/schemas/CloudCall" } } } },
        "401": { description: "Unauthorized", ...ERROR_RESPONSE },
        "404": { description: "Call not found", ...ERROR_RESPONSE },
      },
    },
  },
  "/v1/calls/{id}/dtmf": {
    post: {
      operationId: "sendCallDtmf",
      summary: "Send keypad DTMF tones (0-9, *, #) during an active phone menu",
      tags: ["Calls"],
      security: BEARER_SECURITY,
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["digits"],
              properties: { digits: { type: "string", pattern: "^[0-9*#ABCDwW]{1,32}$", example: "2" } },
            },
          },
        },
      },
      responses: {
        "200": {
          description: "DTMF sent",
          content: { "application/json": { schema: { type: "object", properties: { ok: { type: "boolean" }, digits: { type: "string" } } } } },
        },
        "404": { description: "Active call not found", ...ERROR_RESPONSE },
      },
    },
  },
  "/v1/calls/{id}/end": {
    post: {
      operationId: "endCall",
      summary: "Hang up an active Cloud Phone call immediately",
      tags: ["Calls"],
      security: BEARER_SECURITY,
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      responses: {
        "200": { description: "Call hung up", content: { "application/json": { schema: { type: "object", properties: { ok: { type: "boolean" } } } } } },
        "404": { description: "Call not found", ...ERROR_RESPONSE },
      },
    },
  },
  "/v1/numbers": {
    get: {
      operationId: "listNumbers",
      summary: "List your verified Caller IDs and dedicated Bluebox phone numbers",
      tags: ["Numbers"],
      security: BEARER_SECURITY,
      responses: {
        "200": {
          description: "Account phone numbers",
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["numbers"],
                properties: { numbers: { type: "array", items: { $ref: "#/components/schemas/PhoneNumber" } } },
              },
            },
          },
        },
      },
    },
  },
  "/v1/numbers/dedicated": {
    post: {
      operationId: "provisionDedicatedNumber",
      summary: "Provision a dedicated Bluebox phone number for inbound and outbound calls",
      tags: ["Numbers"],
      security: BEARER_SECURITY,
      requestBody: {
        required: false,
        content: {
          "application/json": {
            schema: {
              type: "object",
              properties: {
                area_code: { type: "string", pattern: "^\\d{3}$", example: "415" },
                carrier: { type: "string", enum: ["telnyx", "twilio"] },
              },
            },
          },
        },
      },
      responses: {
        "201": {
          description: "Provisioned dedicated number",
          content: { "application/json": { schema: { type: "object", properties: { number: { $ref: "#/components/schemas/PhoneNumber" } } } } },
        },
      },
    },
  },
  "/v1/numbers/{id}": {
    delete: {
      operationId: "releaseNumber",
      summary: "Release a verified Caller ID or dedicated Bluebox number",
      tags: ["Numbers"],
      security: BEARER_SECURITY,
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      responses: {
        "200": { description: "Number released", content: { "application/json": { schema: { type: "object", properties: { ok: { type: "boolean" } } } } } },
        "404": { description: "Number not found", ...ERROR_RESPONSE },
      },
    },
  },
};

/** @throws {never} */
export function buildOpenApiSpec(origin: string): Readonly<Record<string, unknown>> {
  const cleanOrigin = origin.replace(/\/+$/, "");
  return {
    openapi: "3.1.0",
    info: {
      title: "Bluebox Cloud API",
      version: "1.0.0",
      description:
        "Make phone calls, synthesize speech in your own cloned or ready voice, transcribe audio, and connect AI assistants (ChatGPT, Claude, Codex, Antigravity) to Bluebox Cloud.",
      contact: {
        name: "Bluebox",
        url: "https://blueboxphone.com",
        email: "hello@blueboxphone.com",
      },
    },
    servers: [{ url: cleanOrigin, description: "Bluebox Cloud" }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          description:
            "Use a Bluebox API key (`bb_...`) created in https://app.blueboxphone.com/keys or an OAuth 2.1 access token issued via /oauth/token.",
        },
      },
      schemas: {
        Error: ERROR_SCHEMA,
        CloudCall: CALL_SCHEMA,
        PhoneNumber: NUMBER_SCHEMA,
      },
    },
    paths: {
      ...SYSTEM_AND_VOICE_PATHS,
      ...CALL_AND_NUMBER_PATHS,
    },
  };
}
