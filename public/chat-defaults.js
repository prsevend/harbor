(function (global) {
  "use strict";

  var PROVIDER_ORDER = ["deepai", "opencode", "freebuff"];
  var DEFAULT_PROVIDER = PROVIDER_ORDER[0];

  function cleanId(value) {
    return typeof value === "string" ? value.trim().toLowerCase() : "";
  }

  function orderProviderIds(ids) {
    var seen = new Set();
    var rest = [];
    (Array.isArray(ids) ? ids : []).forEach(function (value) {
      var id = cleanId(value);
      if (!id || seen.has(id)) return;
      seen.add(id);
      if (PROVIDER_ORDER.indexOf(id) < 0) rest.push(id);
    });
    var ordered = PROVIDER_ORDER.filter(function (id) { return seen.has(id); });
    return ordered.concat(rest);
  }

  function pickProvider(chosen, available, isSelectable) {
    var check = typeof isSelectable === "function" ? isSelectable : function () { return true; };
    var chosenId = cleanId(chosen);
    if (chosenId && check(chosenId)) return chosenId;
    if (check(DEFAULT_PROVIDER)) return DEFAULT_PROVIDER;
    var list = orderProviderIds(available);
    for (var index = 0; index < list.length; index += 1) {
      if (check(list[index])) return list[index];
    }
    return DEFAULT_PROVIDER;
  }

  global.HarborChatDefaults = {
    PROVIDER_ORDER: PROVIDER_ORDER.slice(),
    DEFAULT_PROVIDER: DEFAULT_PROVIDER,
    orderProviderIds: orderProviderIds,
    pickProvider: pickProvider
  };
})(typeof window !== "undefined" ? window : globalThis);
