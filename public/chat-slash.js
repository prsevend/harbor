(function (global) {
  "use strict";

  var COMMANDS = [
    { name: "skills", label: "Skills", description: "Choose an installed skill to use", submenu: "skills" },
    { name: "mcps", label: "MCPs", description: "Choose an MCP server to use", submenu: "mcps" },
    { name: "model", label: "Model", description: "Switch the model or provider", submenu: "model" },
    { name: "effort", label: "Effort", description: "Set thinking effort", submenu: "effort" },
    { name: "compact", label: "Compact", description: "Summarize the chat and reduce context use", action: "compact" },
    { name: "agents", label: "Agents", description: "Spawn a team of agents", action: "agents" },
    { name: "new", label: "New chat", description: "Start a new chat", action: "new" },
    { name: "clear", label: "Clear", description: "Clear the message box and attachments", action: "clear" }
  ];

  function clean(value) {
    return typeof value === "string" ? value.trim().toLowerCase() : "";
  }

  function matchInput(value) {
    if (typeof value !== "string" || value.charAt(0) !== "/") return null;
    var match = /^\/([A-Za-z0-9_-]*)(?:[ \t]+([\s\S]*))?$/.exec(value);
    if (!match) return null;
    return { token: clean(match[1]), query: typeof match[2] === "string" ? match[2].trim() : "" };
  }

  function resolveInput(value) {
    var parsed = matchInput(value);
    if (!parsed) return null;
    var exact = null;
    for (var index = 0; index < COMMANDS.length; index += 1) {
      if (COMMANDS[index].name === parsed.token) {
        exact = COMMANDS[index];
        break;
      }
    }
    if (exact) {
      if (exact.submenu) {
        return { mode: exact.submenu, command: exact, query: parsed.query, items: [] };
      }
      return { mode: "commands", command: null, query: "", items: parsed.query ? [] : [exact] };
    }
    if (parsed.query) return { mode: "commands", command: null, query: "", items: [] };
    var needle = parsed.token;
    var items = COMMANDS.filter(function (command) {
      if (command.name.indexOf(needle) === 0) return true;
      var label = command.label.toLowerCase().replace(/[^a-z0-9]/g, "");
      return label.indexOf(needle.replace(/[^a-z0-9]/g, "")) === 0;
    });
    if (!needle) items = COMMANDS.slice();
    return { mode: "commands", command: null, query: needle, items: items };
  }

  function filterEntries(entries, query, fields) {
    var list = Array.isArray(entries) ? entries : [];
    var needle = clean(query);
    if (!needle) return list.slice();
    var tokens = needle.split(/\s+/).filter(Boolean);
    if (!tokens.length) return list.slice();
    var keys = Array.isArray(fields) && fields.length ? fields : null;
    return list.filter(function (entry) {
      if (!entry || typeof entry !== "object") return false;
      var haystack = (keys || Object.keys(entry)).map(function (key) {
        var value = entry[key];
        if (value === null || value === undefined) return "";
        if (Array.isArray(value)) return value.join(" ");
        return typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? String(value) : "";
      }).join(" ").toLowerCase();
      return tokens.every(function (token) { return haystack.indexOf(token) >= 0; });
    });
  }

  function commandText(name) {
    return "/" + String(name || "");
  }

  global.HarborChatSlash = {
    COMMANDS: COMMANDS.slice(),
    matchInput: matchInput,
    resolveInput: resolveInput,
    filterEntries: filterEntries,
    commandText: commandText
  };
})(typeof window !== "undefined" ? window : globalThis);
