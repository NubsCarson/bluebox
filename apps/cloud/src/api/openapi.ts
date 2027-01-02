// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"; spec/cloud/money.md, "Story: Pay first, then use"
import { MOST_TASK_LETTERS } from "../calls/policy.ts";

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
    status: { type: "string", enum: ["starting", "ringing", "talking", "done", "failed"] },
    seconds: { type: "integer", minimum: 0 },
    max_seconds: { type: "integer", minimum: 60 },
    charged_micros: { type: "integer", minimum: 0 },
    reserved_micros: { type: "integer", minimum: 0 },
    broke: { type: "boolean" },
    ending: { type: "boolean" },
    carrier_call_id: { type: ["string", "null"] },
    result: { type: "string", description: "How the call ended, in one sentence" },
    created_at: { type: "integer" },
    ended_at: { type: ["integer", "null"] },
    turns: {
      type: "array",
      description: "What both sides said. Words, names and numbers are deleted 7 days after the call.",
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
    verifiedAt: { type: ["integer", "null"] },
    createdAt: { type: "integer" },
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
      tags: ["Finding"],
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
        "402": { description: "No open plan", ...ERROR_RESPONSE },
        "429": { description: "The look-ups of today are used up", ...ERROR_RESPONSE },
        "503": { description: "Finding numbers is switched off", ...ERROR_RESPONSE },
      },
    },
  },
};

const CALL_AND_NUMBER_PATHS: Readonly<Record<string, unknown>> = {
  "/v1/calls": {
    get: {
      operationId: "listCalls",
      summary: "List the latest calls, and how many are running now",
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
        "503": { description: "Calls are switched off", ...ERROR_RESPONSE },
      },
    },
    post: {
      operationId: "startCall",
      summary: "Call an ordinary US phone number",
      description:
        "Bluebox calls the number, says for whom it calls, and says that it is an AI when asked. One call at a time, for at most 10 minutes. It needs an open plan and a number of your own to call from, and it is paid from your balance. A call that breaks on our side costs nothing. Calls are never recorded.",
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
                to: { type: "string", example: "+14155550199", description: "An ordinary US phone number in E.164 format" },
                task: { type: "string", maxLength: MOST_TASK_LETTERS, example: "Book a table for 4 on Friday at 7pm." },
                caller_name: { type: "string", example: "Alex" },
                voice: { type: "string", example: "ready_skylar", description: "A voice from GET /v1/voices" },
                from: { type: "string", example: "+14155550100", description: "One of your numbers from GET /v1/numbers" },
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
        "402": { description: "No open plan, or not enough balance", ...ERROR_RESPONSE },
        "403": { description: "No number of your own to call from, a number that wants no calls, or a task that is not allowed", ...ERROR_RESPONSE },
        "404": { description: "This voice is not yours", ...ERROR_RESPONSE },
        "429": { description: "A call is running already, or too many calls", ...ERROR_RESPONSE },
        "503": { description: "Calls are switched off", ...ERROR_RESPONSE },
      },
    },
  },
  "/v1/calls/{id}": {
    get: {
      operationId: "getCall",
      summary: "See the status, the result and the words of a call",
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
      summary: "Press keys (0-9, *, #) during a call",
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
      summary: "Hang up a running call at once",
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
      summary: "List your numbers: the confirmed ones to call from, and the rented ones that also answer",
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
      summary: "Rent a phone number that calls and answers",
      description: "It is paid each month from your balance, and the answer says how much. Only an API key may do this, never a connected AI app.",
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
        "401": { description: "Unauthorized", ...ERROR_RESPONSE },
        "402": { description: "No open plan, or not enough balance", ...ERROR_RESPONSE },
        "403": { description: "A connected AI app cannot rent a number", ...ERROR_RESPONSE },
        "503": { description: "Calls are switched off", ...ERROR_RESPONSE },
      },
    },
  },
  "/v1/numbers/{id}": {
    delete: {
      operationId: "releaseNumber",
      summary: "Give a number back",
      description: "Only an API key may do this, never a connected AI app.",
      tags: ["Numbers"],
      security: BEARER_SECURITY,
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      responses: {
        "200": { description: "Number released", content: { "application/json": { schema: { type: "object", properties: { ok: { type: "boolean" } } } } } },
        "403": { description: "A connected AI app cannot give a number back", ...ERROR_RESPONSE },
        "404": { description: "Number not found", ...ERROR_RESPONSE },
      },
    },
  },
};

/** @throws {never} */
export function buildOpenApiSpec(origin: string, callsOpen: boolean): Readonly<Record<string, unknown>> {
  const cleanOrigin = origin.replace(/\/+$/, "");
  return {
    openapi: "3.1.0",
    info: {
      title: "Bluebox Cloud API",
      version: "1.0.0",
      description:
        `${callsOpen ? "Call US phone numbers, turn" : "Turn"} text into speech in your own copied voice or a ready voice, turn speech into text, and connect AI apps such as ChatGPT and Claude at ${cleanOrigin}/mcp.`,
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
            `Use a Bluebox API key (\`bbx_key_...\`), made at ${cleanOrigin}/keys.${callsOpen ? " The calls and numbers also take the OAuth 2.1 access token of a connected AI app." : ""}`,
        },
      },
      schemas: {
        Error: ERROR_SCHEMA,
        ...(callsOpen ? { CloudCall: CALL_SCHEMA, PhoneNumber: NUMBER_SCHEMA } : {}),
      },
    },
    paths: {
      ...SYSTEM_AND_VOICE_PATHS,
      ...(callsOpen ? CALL_AND_NUMBER_PATHS : {}),
    },
  };
}
