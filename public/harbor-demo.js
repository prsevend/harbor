(function (root, factory) {
  "use strict";
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof window !== "undefined") window.HarborDemo = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  var DAY_MS = 86400000;
  var HOUR_MS = 3600000;
  var HISTORY_DAYS = 120;

  var PROVIDERS = [
    {
      id: "codex", name: "Codex", shortName: "Codex", color: "#0F9D87", logo: "/icons/codex.svg",
      tagline: "Example Codex usage and agent sessions.",
      baseDaily: 52000000,
      models: [
        { id: "gpt-5.6-terra", label: "GPT-5.6 Terra", weight: 0.5, contextWindow: 400000, maxTokens: 128000, reasoning: true, input: ["text", "image"], rates: { input: 2, output: 12, cacheRead: 0.2, cacheWrite: 2.5, reasoning: 12 } },
        { id: "gpt-5.6-luna", label: "GPT-5.6 Luna", weight: 0.32, contextWindow: 272000, maxTokens: 128000, reasoning: true, input: ["text", "image"], rates: { input: 0.2, output: 1.2, cacheRead: 0.02, cacheWrite: 0.25, reasoning: 1.2 } },
        { id: "gpt-5.6-sol", label: "GPT-5.6 Sol", weight: 0.18, contextWindow: 1000000, maxTokens: 128000, reasoning: true, input: ["text"], rates: { input: 5, output: 30, cacheRead: 0.5, cacheWrite: 6.25, reasoning: 30 } }
      ],
      sessions: ["Checkout redesign plan", "Billing worker cleanup", "Type-safe route loaders", "Pricing copy pass", "Review queue triage", "Search ranking notes"]
    },
    {
      id: "claude", name: "Claude Code", shortName: "Claude Code", color: "#C15F3C", logo: "/icons/claude.svg",
      tagline: "Example Claude Code usage and agent sessions.",
      baseDaily: 38000000,
      models: [
        { id: "claude-opus-5-5", label: "Claude Opus 5.5", weight: 0.34, contextWindow: 500000, maxTokens: 64000, reasoning: true, input: ["text", "image"], rates: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5, reasoning: 20 } },
        { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", weight: 0.42, contextWindow: 500000, maxTokens: 64000, reasoning: true, input: ["text", "image"], rates: { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5, reasoning: 10 } },
        { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", weight: 0.16, contextWindow: 200000, maxTokens: 32000, reasoning: true, input: ["text", "image"], rates: { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125, reasoning: 0.5 } },
        { id: "claude-fable-5-1", label: "Claude Fable 5.1", weight: 0.08, contextWindow: 300000, maxTokens: 32000, reasoning: true, input: ["text", "image"], rates: { input: 10, output: 50, cacheRead: 0.25, cacheWrite: 12.5, reasoning: 50 } }
      ],
      sessions: ["Payment form review", "Rate limit copy check", "Migration safety notes", "Test plan critique", "Design spec read-through", "API error wording"]
    },
    {
      id: "deepseek", name: "DeepSeek Harness", shortName: "DeepSeek Harness", color: "#4d6bfe", logo: "/icons/deepseek.svg",
      tagline: "Example DeepSeek Harness usage and agent sessions.",
      baseDaily: 40000000,
      models: [
        { id: "deepseek-v4.1-flash", label: "DeepSeek V4.1 Flash 1214", weight: 0.28, contextWindow: 256000, maxTokens: 64000, reasoning: true, input: ["text"], rates: { input: 0.3, output: 1.2, cacheRead: 0.006, cacheWrite: 0, reasoning: 1.2 } },
        { id: "deepseek-v4.1-flash-fast", label: "DeepSeek V4.1 Flash 1017 Fast", weight: 0.2, contextWindow: 256000, maxTokens: 64000, reasoning: true, input: ["text"], rates: { input: 0.3, output: 1.2, cacheRead: 0.006, cacheWrite: 0, reasoning: 1.2 } },
        { id: "deepseek-v4.1-flash-1017", label: "DeepSeek V4.1 Flash 1017", weight: 0.22, contextWindow: 256000, maxTokens: 64000, reasoning: true, input: ["text"], rates: { input: 0.3, output: 0.6, cacheRead: 0.02, cacheWrite: 0, reasoning: 0.6 } },
        { id: "deepseek-v4-pro", label: "DeepSeek V4 Pro", weight: 0.2, contextWindow: 512000, maxTokens: 64000, reasoning: true, input: ["text", "image"], rates: { input: 1.32, output: 3.96, cacheRead: 0.044, cacheWrite: 0, reasoning: 3.96 } },
        { id: "deepseek-v4-flash", label: "DeepSeek V4 Flash", weight: 0.1, contextWindow: 512000, maxTokens: 64000, reasoning: true, input: ["text"], rates: { input: 0.3, output: 1.2, cacheRead: 0.006, cacheWrite: 0, reasoning: 1.2 } }
      ],
      sessions: ["Verify card error paths", "Cache warm-up script", "Flaky test triage", "Audit webhook retries", "Harness MCP retry policy", "Tool timeout budget", "Query plan review", "Error budget audit", "Session replay check", "Approval gate notes"]
    },
    {
      id: "antigravity", name: "Antigravity", shortName: "Antigravity", color: "#4285f4", logo: "/icons/spark.svg",
      tagline: "Example Antigravity usage and agent sessions.",
      baseDaily: 11000000,
      models: [
        { id: "gemini-3-pro", label: "Gemini 3 Pro", weight: 0.5, contextWindow: 1000000, maxTokens: 64000, reasoning: true, input: ["text", "image"], rates: { input: 2, output: 12, cacheRead: 0, cacheWrite: 0, reasoning: 12 } },
        { id: "gemini-3-flash", label: "Gemini 3 Flash", weight: 0.35, contextWindow: 1000000, maxTokens: 64000, reasoning: true, input: ["text", "image"], rates: { input: 0.675, output: 4.05, cacheRead: 0.068, cacheWrite: 0, reasoning: 4.05 } },
        { id: "gemini-3.1-pro-preview", label: "Gemini 3.1 Pro Preview", weight: 0.15, contextWindow: 1000000, maxTokens: 64000, reasoning: true, input: ["text", "image"], rates: { input: 2, output: 12, cacheRead: 0.2, cacheWrite: 0, reasoning: 12 } }
      ],
      sessions: ["Polish onboarding motion", "Reduced-motion check", "Hero illustration pass", "Empty state copy", "Chart color review", "Landing page audit"]
    }
  ];

  var PROVIDER_BY_ID = {};
  PROVIDERS.forEach(function (provider) { PROVIDER_BY_ID[provider.id] = provider; });

  function pad2(value) { return value < 10 ? "0" + value : String(value); }
  function dayKey(ms) {
    var d = new Date(ms);
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }
  function dayStart(ms) {
    var d = new Date(ms);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  }
  function iso(ms) { return new Date(ms).toISOString(); }
  function round(value) { return Math.round(value); }

  function hashSeed(text) {
    var hash = 2166136261;
    for (var i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }

  function makeRng(seed) {
    var state = seed >>> 0;
    return function () {
      state = (state + 0x6D2B79F5) >>> 0;
      var t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function tokenParts(total, rng) {
    var spread = 0.94 + rng() * 0.12;
    var input = round(total * 0.46 * spread);
    var cacheRead = round(total * 0.31 * (0.9 + rng() * 0.2));
    var output = round(total * 0.13 * (0.9 + rng() * 0.2));
    var reasoning = round(total * 0.05 * (0.8 + rng() * 0.4));
    var cacheWrite = Math.max(0, round(total - input - cacheRead - output - reasoning));
    return {
      input: input,
      output: output,
      reasoning: reasoning,
      cacheRead: cacheRead,
      cacheWrite: cacheWrite,
      total: input + output + reasoning + cacheRead + cacheWrite
    };
  }

  function buildProviderData(provider, now) {
    var today = dayStart(now);
    var rng = makeRng(hashSeed(provider.id + "|" + dayKey(today)));
    var daily = [];
    var totalCost = 0;
    var totals = { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
    for (var offset = HISTORY_DAYS - 1; offset >= 0; offset -= 1) {
      var dateMs = today - offset * DAY_MS;
      var date = dayKey(dateMs);
      var weekday = new Date(dateMs).getDay();
      var weekend = weekday === 0 || weekday === 6 ? 0.62 : 1;
      var trend = 0.72 + ((HISTORY_DAYS - offset) / HISTORY_DAYS) * 0.5;
      var dayTotal = provider.baseDaily * weekend * trend * (0.68 + rng() * 0.64);
      var models = [];
      var daySum = 0;
      provider.models.forEach(function (model) {
        var share = model.weight * (0.75 + rng() * 0.5);
        var parts = tokenParts(dayTotal * share, rng);
        models.push({
          id: model.id,
          name: model.label,
          tokens: {
            input: parts.input,
            output: parts.output,
            reasoning: parts.reasoning,
            cacheRead: parts.cacheRead,
            cacheWrite: parts.cacheWrite,
            total: parts.total
          }
        });
        daySum += parts.total;
        var rates = model.rates || {};
        totalCost += (parts.input * (rates.input || 0)
          + parts.output * (rates.output || 0)
          + parts.reasoning * (rates.reasoning || 0)
          + parts.cacheRead * (rates.cacheRead || 0)
          + parts.cacheWrite * (rates.cacheWrite || 0)) / 1000000;
      });
      Object.keys(totals).forEach(function (key) {
        models.forEach(function (item) { totals[key] += item.tokens[key]; });
      });
      daily.push({ date: date, tokens: daySum, models: models });
    }
    var hourlyRng = makeRng(hashSeed(provider.id + "|hours|" + dayKey(today)));
    var sessionsSeries = [];
    for (var h = 0; h < 36; h += 1) {
      var ts = now - h * HOUR_MS - Math.round(hourlyRng() * 900000);
      var weight = h < 10 ? 1 : 0.55;
      if (hourlyRng() < 0.32) continue;
      sessionsSeries.push({ ts: ts, tokens: round(provider.baseDaily / 26 * weight * (0.4 + hourlyRng() * 1.3)) });
    }
    sessionsSeries.sort(function (a, b) { return a.ts - b.ts; });
    var sessionRng = makeRng(hashSeed(provider.id + "|sessions"));
    var sessionList = provider.sessions.map(function (title, index) {
      var model = provider.models[index % provider.models.length];
      var parts = tokenParts(260000 + sessionRng() * 4200000, sessionRng);
      return {
        id: "demo-session-" + provider.id + "-" + index,
        title: title,
        model: model.id,
        modelName: model.label,
        effort: index % 2 === 0 ? "max" : "high",
        updatedAt: iso(now - (index + 1) * 3.4 * HOUR_MS - sessionRng() * HOUR_MS),
        tokens: { input: parts.input, output: parts.output, reasoning: parts.reasoning, cacheRead: parts.cacheRead, cacheWrite: parts.cacheWrite, total: parts.total },
        totalTokens: parts.total,
        provider: provider.id
      };
    });
    var limitRng = makeRng(hashSeed(provider.id + "|limits|" + dayKey(today)));
    var limits = [
      {
        id: provider.id + "-window-5h",
        label: "5-hour limit",
        kind: "window",
        windowMinutes: 300,
        usedPercent: round(18 + limitRng() * 58),
        resetsAt: iso(now + Math.round((1 + limitRng() * 4) * HOUR_MS)),
        plan: provider.id === "deepseek" ? "Builder" : "Pro",
        source: "HarborDemo example data"
      },
      {
        id: provider.id + "-window-week",
        label: "Weekly limit",
        kind: "window",
        windowMinutes: 10080,
        usedPercent: round(26 + limitRng() * 54),
        resetsAt: iso(now + Math.round((1 + limitRng() * 5) * DAY_MS)),
        plan: provider.id === "deepseek" ? "Builder" : "Pro",
        source: "HarborDemo example data"
      }
    ];
    var models = provider.models.map(function (model) {
      return {
        id: model.id,
        label: model.label,
        name: model.label,
        provider: provider.id,
        contextWindow: model.contextWindow,
        maxTokens: model.maxTokens,
        reasoning: model.reasoning,
        input: model.input,
        notes: "Example model entry for HarborDemo."
      };
    });
    return {
      provider: {
        id: provider.id,
        name: provider.name,
        shortName: provider.shortName,
        color: provider.color,
        logo: provider.logo,
        status: "local",
        configured: true,
        source: "HarborDemo example data",
        tokens: totals,
        costUsd: Math.round(totalCost * 100) / 100,
        costEstimated: true,
        sessions: sessionList,
        limits: limits,
        models: models,
        notes: ["Example data from the HarborDemo setting. Cost is estimated at API list prices."],
        lastChecked: iso(now)
      },
      series: {
        source: "HarborDemo example data",
        daily: daily,
        sessions: sessionsSeries
      }
    };
  }

  var AGENT_DEFS = [
    { id: "codex:demo-main", name: "Ship checkout redesign", provider: "codex", model: "gpt-5.6-terra", status: "running", role: "Lead", parentId: "", startedMin: 48, updatedMin: 1, lastMessage: "Waiting on the Claude and DeepSeek branches to report back.", activity: { type: "thinking", title: "Planning checkout states", detail: "Splitting the redesign into form, verification and copy work." }, changedFiles: ["docs/demo/checkout-plan.md"] },
    { id: "claude:demo-coder", name: "Implement payment form states", provider: "claude", model: "claude-sonnet-5-5", status: "running", role: "Coder", parentId: "codex:demo-main", startedMin: 31, updatedMin: 2, lastMessage: "Writing card error states for the payment form.", activity: { type: "editing", title: "Editing PaymentForm.tsx", detail: "Adding inline validation and retry states." }, changedFiles: ["src/checkout/PaymentForm.tsx", "src/checkout/useCardState.ts"] },
    { id: "deepseek:demo-verifier", name: "Verify card error paths", provider: "deepseek", model: "deepseek-v4.1-flash", status: "running", role: "Verifier", parentId: "claude:demo-coder", startedMin: 18, updatedMin: 1, lastMessage: "Running checkout error-path tests.", activity: { type: "terminal", title: "Running payment error tests", detail: "npm run test:checkout" }, changedFiles: ["test/checkout/payment-errors.test.ts"] },
    { id: "deepseek:demo-research", name: "Audit webhook retries", provider: "deepseek", model: "deepseek-v4.1-flash-1017", status: "completed", role: "Researcher", parentId: "codex:demo-main", startedMin: 40, updatedMin: 9, lastMessage: "Found 3 retry gaps in the billing webhook handler.", activity: { type: "file", title: "Writing webhook audit", detail: "Listing retry gaps and suggested fixes." }, changedFiles: ["docs/demo/webhook-audit.md"] },
    { id: "codex:demo-copy", name: "Rewrite pricing labels", provider: "codex", model: "gpt-5.6-luna", status: "completed", role: "Writer", parentId: "codex:demo-main", startedMin: 36, updatedMin: 14, lastMessage: "Updated all pricing labels and empty states.", changedFiles: ["src/checkout/copy.ts"] },
    { id: "antigravity:demo-ui", name: "Polish onboarding motion", provider: "antigravity", model: "gemini-3-pro", status: "running", role: "Designer", parentId: "", startedMin: 26, updatedMin: 3, lastMessage: "Tuning the onboarding transition curves.", activity: { type: "editing", title: "Editing motion.ts", detail: "Softening the step transition easing." }, changedFiles: ["src/onboarding/motion.ts"] },
    { id: "antigravity:demo-motion", name: "Check reduced-motion styles", provider: "antigravity", model: "gemini-3-flash", status: "completed", role: "Verifier", parentId: "antigravity:demo-ui", startedMin: 20, updatedMin: 12, lastMessage: "Reduced-motion overrides cover all new transitions." },
    { id: "claude:demo-review", name: "Review API rate limits", provider: "claude", model: "claude-opus-5-5", status: "completed", role: "Critic", parentId: "", startedMin: 55, updatedMin: 22, lastMessage: "Two limit windows need clearer reset copy." },
    { id: "deepseek:demo-cache", name: "Cache warm-up script", provider: "deepseek", model: "deepseek-v4.1-flash-fast", status: "completed", role: "Optimizer", parentId: "", startedMin: 70, updatedMin: 27, lastMessage: "Warm-up script cuts first render by 18% in demo data." },
    { id: "deepseek:demo-mcp", name: "Check DeepSeek Harness MCP retries", provider: "deepseek", model: "deepseek-v4-flash", status: "completed", role: "Executor", parentId: "", startedMin: 82, updatedMin: 33, lastMessage: "Retry policy verified with 3 simulated timeouts." },
    { id: "codex:demo-old", name: "Refactor billing jobs", provider: "codex", model: "gpt-5.6-sol", status: "completed", role: "Coder", parentId: "", startedMin: 95, updatedMin: 38, lastMessage: "Billing jobs now share one retry helper." }
  ];

  function providerLabel(id) {
    var provider = PROVIDER_BY_ID[id];
    return provider ? provider.name : id;
  }

  function modelDef(providerId, modelId) {
    var provider = PROVIDER_BY_ID[providerId];
    if (!provider) return null;
    return provider.models.find(function (model) { return model.id === modelId; }) || null;
  }

  function buildAgents(now) {
    return AGENT_DEFS.map(function (def) {
      var provider = PROVIDER_BY_ID[def.provider];
      var model = modelDef(def.provider, def.model);
      var modelName = model ? model.label : def.model;
      var threadId = def.id.slice(def.id.indexOf(":") + 1);
      var cwd = "C:/HarborDemo/atlas-checkout";
      return {
        id: def.id,
        name: def.name,
        title: def.name,
        task: def.name,
        provider: def.provider,
        providerName: providerLabel(def.provider),
        model: def.model,
        modelName: modelName,
        effort: "max",
        status: def.status,
        role: def.role,
        parentId: def.parentId || null,
        cwd: cwd,
        runtime: providerLabel(def.provider) + " (demo)",
        host: "127.0.0.1",
        startedAt: iso(now - def.startedMin * 60000),
        updatedAt: iso(now - def.updatedMin * 60000),
        lastActivityAt: iso(now - def.updatedMin * 60000),
        lastMessage: def.lastMessage || "",
        activity: def.activity || null,
        changedFiles: Array.isArray(def.changedFiles) ? def.changedFiles : [],
        threadId: threadId,
        conversationId: threadId,
        link: "t3-thread://v1/" + threadId,
        chatUrl: "t3-thread://v1/" + threadId,
        codeUrl: "vscode://file/" + cwd,
        source: "HarborDemo example data"
      };
    });
  }

  function message(id, role, text, createdAt, extra) {
    return Object.assign({ id: id, role: role, text: text, createdAt: createdAt, streaming: false }, extra || {});
  }

  var CHAT_DEFS = [
    {
      provider: "codex", id: "demo-chat-codex", title: "Checkout redesign plan", model: "gpt-5.6-terra", updatedMin: 6, status: "completed",
      messages: [
        { role: "user", text: "Plan the checkout redesign. Keep the payment form simple and split the work so Claude Code and DeepSeek Harness can help.", min: 42 },
        { role: "assistant", text: "Here is the split I would use:\n\n1. **Claude Code** owns the payment form states.\n2. **DeepSeek Harness** verifies card error paths under Claude Code.\n3. **DeepSeek Harness** audits webhook retries in parallel.\n4. **GPT-5.6 Luna** rewrites the pricing labels.\n\nI will keep the checkout layout unchanged and focus on validation, retries and clearer copy.", min: 38, thinking: "The user wants a plan for the checkout redesign. Keep the payment form simple. Split the work between Claude Code and DeepSeek Harness. I will list four clear tasks and note that the layout stays the same." }
      ]
    },
    {
      provider: "claude", id: "demo-chat-claude", title: "Review payment form errors", model: "claude-sonnet-5-5", updatedMin: 16, status: "completed",
      messages: [
        { role: "user", text: "Review the payment form error states for missing card fields and declined cards.", min: 34 },
        { role: "assistant", text: "The current form has two gaps:\n\n- Declined cards show a generic banner instead of an inline message.\n- The retry button is disabled while the form is still validating.\n\nI added inline field errors and kept the retry action enabled once the server responds.", min: 28, thinking: "Check the error states for empty fields and declined cards. The banner is too generic and the retry button blocks while the form validates. Inline field errors and an enabled retry after the server responds will fix both gaps." }
      ]
    },
    {
      provider: "deepseek", id: "demo-chat-deepseek", title: "Verifier notes for checkout", model: "deepseek-v4.1-flash", updatedMin: 24, status: "completed",
      messages: [
        { role: "user", text: "Which checkout error paths should the verifier agent cover?", min: 30 },
        { role: "assistant", text: "Cover these paths first:\n\n- Empty card number and expired date\n- Declined card with a retry\n- Network timeout while confirming payment\n- Double submit protection\n\nAll four pass in the demo test run.", min: 24, thinking: "List the checkout error paths the verifier agent should cover first: empty card fields, expired date, declined card with a retry, network timeout and double submit protection. Report that all four pass in the demo run." }
      ]
    },
    {
      provider: "deepseek", id: "demo-chat-deepseek-audit", title: "Webhook retry audit", model: "deepseek-v4.1-flash-1017", updatedMin: 36, status: "completed",
      messages: [
        { role: "user", text: "Audit the billing webhook handler for missing retries.", min: 44 },
        { role: "assistant", text: "I found three retry gaps:\n\n- Timeouts are not retried when the gateway closes early.\n- The retry counter resets after a restart.\n- Duplicate events are not de-duplicated by event id.\n\nA short audit note is saved in `docs/demo/webhook-audit.md`.", min: 36, thinking: "Audit the billing webhook handler for missing retries. Timeouts, a reset retry counter and duplicate events are the three likely gaps. Check the gateway close path, the retry counter and event id de-duplication, then save a short audit note." }
      ]
    },
    {
      provider: "antigravity", id: "demo-chat-antigravity", title: "Onboarding motion pass", model: "gemini-3-pro", updatedMin: 11, status: "completed",
      messages: [
        { role: "user", text: "Make the onboarding screens feel smoother without slowing people down.", min: 27 },
        { role: "assistant", text: "I softened the step transitions and shortened the fade on the first screen. Reduced-motion styles now skip the new movement while keeping the layout stable.", min: 11, thinking: "Soften the step transitions without slowing the flow. Shorten the first screen fade. Make sure reduced-motion styles skip the new movement and keep the layout stable." }
      ]
    },
    {
      provider: "codex", id: "demo-chat-codex-2", title: "Billing worker cleanup", model: "gpt-5.6-luna", updatedMin: 58, status: "completed",
      messages: [
        { role: "user", text: "Can the billing workers share one retry helper?", min: 80 },
        { role: "assistant", text: "Yes. I pulled the retry and backoff logic into one helper and updated the three billing workers to use it.", min: 58, thinking: "The billing workers repeat the same retry and backoff logic. One shared helper will remove that duplication. Update the three workers to use it." }
      ]
    }
  ];

  var extraConversations = [];

  function buildConversation(def, now) {
    var provider = PROVIDER_BY_ID[def.provider];
    var model = modelDef(def.provider, def.model);
    var modelName = model ? model.label : def.model;
    var messages = (def.messages || []).map(function (item, index) {
      var createdAt = iso(now - item.min * 60000);
      return message(def.id + "-m" + index, item.role, item.text, createdAt, item.role === "assistant" ? {
        model: def.model,
        modelName: modelName,
        effort: "max",
        ...(item.thinking ? { thinking: item.thinking } : {})
      } : null);
    });
    var last = messages.length ? messages[messages.length - 1] : null;
    var updatedAt = iso(now - def.updatedMin * 60000);
    return {
      id: def.id,
      provider: def.provider,
      providerName: providerLabel(def.provider),
      title: def.title,
      model: def.model,
      modelName: modelName,
      effort: "max",
      status: def.status || "completed",
      running: def.status === "running",
      createdAt: iso(now - (def.updatedMin + 25) * 60000),
      updatedAt: updatedAt,
      lastMessage: last ? last.text : "",
      lastMessageAt: last ? last.createdAt : updatedAt,
      messages: messages,
      error: null,
      localError: null,
      pending: false,
      changedFiles: Array.isArray(def.changedFiles) ? def.changedFiles : [],
      sessionInfo: {
        messages: messages.length,
        turns: messages.filter(function (item) { return item.role === "user"; }).length,
        runs: Math.max(1, messages.filter(function (item) { return item.role === "user"; }).length),
        tokens: { input: 184000 + messages.length * 9000, output: 21000 + messages.length * 1200, cacheRead: 96000, total: 325000 + messages.length * 11000 },
        commands: messages.length > 2 ? [{ value: "npm run test:checkout", count: 1 }] : [],
        commandCount: messages.length > 2 ? 1 : 0,
        skills: [],
        skillCount: 0,
        tools: ["read_files", "bash"]
      },
      activityItems: [],
      activity: null,
      source: "HarborDemo example data"
    };
  }

  function buildConversations(now) {
    var extraKeys = new Set(extraConversations.map(function (item) { return item.provider + "::" + item.id; }));
    var base = CHAT_DEFS.filter(function (def) { return !extraKeys.has(def.provider + "::" + def.id); }).map(function (def) {
      return buildConversation(def, now);
    });
    return base.concat(extraConversations.map(function (item) { return clone(item); }));
  }

  function conversationSummary(item) {
    return {
      id: item.id,
      provider: item.provider,
      providerName: item.providerName,
      title: item.title,
      model: item.model,
      modelName: item.modelName,
      effort: item.effort,
      status: item.status,
      running: item.running,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      lastMessage: item.lastMessage,
      lastMessageAt: item.lastMessageAt,
      source: item.source
    };
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function isDemoProvider(providerId) {
    return Boolean(PROVIDER_BY_ID[String(providerId || "").trim().toLowerCase()]);
  }

  function isDemoConversation(conversation) {
    return Boolean(conversation && isDemoProvider(conversation.provider));
  }

  function modelsFor(providerId) {
    var provider = PROVIDER_BY_ID[String(providerId || "").trim().toLowerCase()];
    if (!provider) return [];
    return provider.models.map(function (model) {
      return { id: model.id, label: model.label, efforts: [], contextWindow: model.contextWindow };
    });
  }

  function buildState(now) {
    var stamp = now || Date.now();
    var providers = [];
    var usageProviders = {};
    PROVIDERS.forEach(function (provider) {
      var built = buildProviderData(provider, stamp);
      providers.push(built.provider);
      usageProviders[provider.id] = built.series;
    });
    var catalogProviders = PROVIDERS.map(function (provider) {
      return {
        id: provider.id,
        name: provider.name,
        shortName: provider.shortName,
        color: provider.color,
        logo: provider.logo,
        mode: "local",
        tagline: provider.tagline,
        description: "Example provider data from the HarborDemo setting."
      };
    });
    var catalogModels = [];
    PROVIDERS.forEach(function (provider) {
      provider.models.forEach(function (model) {
        catalogModels.push({
          id: model.id,
          label: model.label,
          name: model.label,
          provider: provider.id,
          contextWindow: model.contextWindow,
          maxTokens: model.maxTokens,
          reasoning: model.reasoning,
          input: model.input,
          notes: "Example model entry for HarborDemo."
        });
      });
    });
    return {
      generatedAt: iso(stamp),
      cwd: "C:/HarborDemo/atlas-checkout",
      demo: true,
      agents: buildAgents(stamp),
      providers: providers,
      usageSeries: { generatedAt: iso(stamp), providers: usageProviders },
      connections: [],
      catalog: { providers: catalogProviders, models: catalogModels },
      detectedProviders: PROVIDERS.map(function (provider) { return provider.id; }),
      detection: {},
      ccusage: null,
      notes: ["HarborDemo example data is on. Turn it off in Settings to see real local data."]
    };
  }

  function demoReply(providerName, modelName, messageText) {
    var clean = String(messageText || "").replace(/\s+/g, " ").trim().slice(0, 120);
    return "**Demo reply from " + modelName + "**\n\nHarborDemo is on, so this is example data. Turn HarborDemo off in Settings to return to real local chats." +
      (clean ? "\n\nYou said: _" + clean + "_" : "") +
      "\n\nProvider: " + providerName + ".";
  }

  function demoThinking(modelName) {
    return "HarborDemo is on, so this reply is example data. Draft a short demo answer from " + modelName + " and say that HarborDemo can be turned off in Settings.";
  }

  function sendMessage(conversation, messageText, attachments) {
    var provider = String(conversation && conversation.provider || "").toLowerCase();
    var id = String(conversation && conversation.id || "");
    var stamp = Date.now();
    var text = String(messageText || (attachments && attachments.length ? "Please review the attached files." : "")).trim();
    var target = extraConversations.find(function (item) { return item.provider === provider && item.id === id; }) || null;
    if (!target) {
      var baseDef = CHAT_DEFS.find(function (item) { return item.provider === provider && item.id === id; });
      if (!baseDef) return Promise.resolve({ ok: false, error: "Demo chat not found." });
      target = clone(buildConversation(baseDef, stamp));
      extraConversations.push(target);
    }
    target.messages.push(message("demo-m-" + stamp + "-u", "user", text, iso(stamp)));
    var reply = message("demo-m-" + stamp + "-a", "assistant", demoReply(providerLabel(provider), target.modelName, text), iso(stamp + 600), { model: target.model, modelName: target.modelName, effort: "max", thinking: demoThinking(target.modelName) });
    target.messages.push(reply);
    target.updatedAt = iso(stamp + 600);
    target.lastMessage = reply.text;
    target.lastMessageAt = reply.createdAt;
    target.status = "completed";
    target.running = false;
    if (target.sessionInfo) {
      target.sessionInfo.messages = target.messages.length;
      target.sessionInfo.turns = (target.sessionInfo.turns || 0) + 1;
      target.sessionInfo.runs = (target.sessionInfo.runs || 0) + 1;
    }
    return new Promise(function (resolve) {
      setTimeout(function () { resolve({ ok: true }); }, 450);
    });
  }

  function createConversation(selection, text, attachments) {
    var provider = String(selection && selection.provider || "codex").toLowerCase();
    if (!isDemoProvider(provider)) provider = "codex";
    var providerDef = PROVIDER_BY_ID[provider];
    var model = String(selection && selection.model || providerDef.models[0].id);
    if (!modelDef(provider, model)) model = providerDef.models[0].id;
    var modelInfo = modelDef(provider, model);
    var stamp = Date.now();
    var id = "demo-chat-new-" + stamp;
    var clean = String(text || "").replace(/\s+/g, " ").trim();
    var title = clean.length > 48 ? clean.slice(0, 47) + "…" : (clean || "New demo chat");
    var created = {
      id: id,
      provider: provider,
      providerName: providerLabel(provider),
      title: title,
      model: model,
      modelName: modelInfo.label,
      effort: "max",
      status: "completed",
      running: false,
      createdAt: iso(stamp),
      updatedAt: iso(stamp),
      lastMessage: "",
      lastMessageAt: iso(stamp),
      messages: [
        message(id + "-m0", "user", clean || "Please review the attached files.", iso(stamp)),
        message(id + "-m1", "assistant", demoReply(providerLabel(provider), modelInfo.label, clean), iso(stamp + 500), { model: model, modelName: modelInfo.label, effort: "max", thinking: demoThinking(modelInfo.label) })
      ],
      error: null,
      localError: null,
      pending: false,
      changedFiles: [],
      sessionInfo: {
        messages: 2,
        turns: 1,
        runs: 1,
        tokens: { input: 8000, output: 1200, cacheRead: 3000, total: 12200 },
        commands: [],
        commandCount: 0,
        skills: [],
        skillCount: 0,
        tools: []
      },
      activityItems: [],
      activity: null,
      source: "HarborDemo example data"
    };
    created.lastMessage = created.messages[1].text;
    created.lastMessageAt = created.messages[1].createdAt;
    extraConversations.unshift(created);
    return clone(created);
  }

  function conversations(now) {
    var stamp = now || Date.now();
    return buildConversations(stamp).map(conversationSummary).sort(function (a, b) {
      return String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""));
    });
  }

  function findConversation(provider, id, now) {
    var stamp = now || Date.now();
    var keyProvider = String(provider || "").toLowerCase();
    var keyId = String(id || "");
    var extra = extraConversations.find(function (item) { return item.provider === keyProvider && item.id === keyId; });
    if (extra) return extra;
    var def = CHAT_DEFS.find(function (item) { return item.provider === keyProvider && item.id === keyId; });
    return def ? buildConversation(def, stamp) : null;
  }

  function conversation(provider, id, now) {
    var found = findConversation(provider, id, now);
    return found ? clone(found) : null;
  }

  return {
    providerIds: PROVIDERS.map(function (provider) { return provider.id; }),
    providers: PROVIDERS.map(function (provider) {
      return { id: provider.id, name: provider.name, shortName: provider.shortName, logo: provider.logo, color: provider.color };
    }),
    isDemoProvider: isDemoProvider,
    isDemoConversation: isDemoConversation,
    modelsFor: modelsFor,
    state: buildState,
    conversations: conversations,
    conversation: conversation,
    createConversation: createConversation,
    sendMessage: sendMessage
  };
});
