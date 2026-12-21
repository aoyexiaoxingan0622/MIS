(() => {
  'use strict';
  const $ = (selector) => document.querySelector(selector);
  const panel = $('#chat-panel');
  const launcher = $('#chat-launcher');
  const messages = $('#chat-messages');
  const form = $('#chat-form');
  const input = $('#chat-input');
  const historyPanel = $('#chat-history');
  const historyList = $('#chat-history-list');
  const historyCount = $('#chat-history-count');
  if (!panel || !launcher || !messages || !form || !input) return;

  const money = new Intl.NumberFormat('en-MY', { style: 'currency', currency: 'MYR', maximumFractionDigits: 0 });
  const moneyExact = new Intl.NumberFormat('en-MY', { style: 'currency', currency: 'MYR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const number = new Intl.NumberFormat('en-MY', { maximumFractionDigits: 0 });
  const historyKey = 'mis-sales-assistant-history-v1';
  const memoryKey = 'mis-sales-assistant-memory-v1';
  let history = [];
  let memory = {};
  let greeted = false;
  let dataPromise;
  let publicEvidencePromise;
  let lastQuestion = '';
  const aiEndpoint = 'https://api.deepseek.com/chat/completions';
  const apiKeyStorageKey = 'mis-deepseek-api-key';
  let sessionApiKey = '';
  let usingSavedApiKey = false;
  const isFollowup = question => /\b(more details?|elaborate|tell me more|break it down|what about|and for|how about|show (?:me )?(?:that|it)|same for|by year|each year|what if|why\b.*\b(?:low|lowest|least))\b/i.test(question.trim());

  function learnFromQuestion(question) {
    const match = question.match(/\b(?:my name is|call me|i am|i'm)\s+([A-Za-z][A-Za-z'’-]*(?:\s+[A-Za-z][A-Za-z'’-]*){0,4})/i);
    if (!match) return;
    memory.name = match[1].trim().replace(/\s+/g, ' ');
    try { localStorage.setItem(memoryKey, JSON.stringify(memory)); }
    catch { /* Current chat can continue if browser storage is unavailable. */ }
  }

  function restoreHistory() {
    try {
      const saved = JSON.parse(localStorage.getItem(historyKey) || '[]');
      if (!Array.isArray(saved)) return;
      history = saved.filter(item => item && ['user', 'assistant'].includes(item.role) && typeof item.text === 'string');
      for (const item of history) renderMessage(item.text, item.role);
      try { memory = JSON.parse(localStorage.getItem(memoryKey) || '{}') || {}; } catch { memory = {}; }
      history.filter(item => item.role === 'user').forEach(item => learnFromQuestion(item.text));
      lastQuestion = [...history].reverse().find(item => item.role === 'user' && !isFollowup(item.text))?.text || [...history].reverse().find(item => item.role === 'user')?.text || '';
      greeted = history.length > 0;
    } catch { history = []; }
  }

  function saveHistory() {
    try { localStorage.setItem(historyKey, JSON.stringify(history)); }
    catch { /* Keep the current conversation usable if browser storage is unavailable. */ }
    renderHistoryList();
  }

  function clearHistory() {
    history = [];
    lastQuestion = '';
    memory = {};
    greeted = false;
    messages.replaceChildren();
    try { localStorage.removeItem(historyKey); localStorage.removeItem(memoryKey); }
    catch { /* The visible conversation is still cleared if storage is unavailable. */ }
    renderHistoryList();
  }

  function renderHistoryList() {
    if (!historyList || !historyCount) return;
    const questions = history.filter(item => item.role === 'user');
    historyCount.textContent = String(questions.length);
    historyList.replaceChildren();
    if (!questions.length) {
      const empty = document.createElement('p');
      empty.className = 'chat-history-empty';
      empty.textContent = 'Questions you ask will appear here.';
      historyList.append(empty);
      return;
    }
    questions.slice().reverse().forEach((item, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'chat-history-item';
      button.textContent = item.text;
      button.title = 'Show this question in the conversation';
      button.addEventListener('click', () => {
        const answer = history[history.indexOf(item) + 1];
        historyPanel.hidden = true;
        $('#chat-history-toggle')?.setAttribute('aria-expanded', 'false');
        if (answer?.role === 'assistant') {
          messages.replaceChildren();
          renderMessage(item.text, 'user');
          renderMessage(answer.text, 'assistant');
        } else {
          const bubble = document.createElement('div');
          bubble.className = 'chat-message user';
          bubble.textContent = item.text;
          messages.append(bubble);
          messages.scrollTop = messages.scrollHeight;
        }
      });
      button.setAttribute('aria-label', `Show saved question ${questions.length - index}: ${item.text}`);
      historyList.append(button);
    });
  }

  async function getData() {
    if (Array.isArray(window.MIS_SALES_DATA) && window.MIS_SALES_DATA.length) return window.MIS_SALES_DATA;
    if (!dataPromise) dataPromise = fetch('sales-data.json').then(r => {
      if (!r.ok) throw new Error('Sales data is not available yet.');
      return r.json();
    }).then(data => (window.MIS_SALES_DATA = data));
    return dataPromise;
  }

  const val = (row, key, alt = '') => row[key] ?? row[alt] ?? '';
  const sum = (items, key) => items.reduce((total, row) => total + (+val(row, key) || 0), 0);
  const orders = items => new Set(items.map(r => val(r, 'order', 'Order ID')).filter(Boolean)).size;
  const sortedGroups = (items, key) => {
    const map = new Map();
    for (const row of items) {
      const name = String(val(row, key) || 'Unspecified');
      if (!map.has(name)) map.set(name, []);
      map.get(name).push(row);
    }
    return [...map].map(([name, group]) => ({ name, rows: group, sales: sum(group, 'sales'), profit: sum(group, 'profit'), qty: sum(group, 'qty') }))
      .sort((a, b) => b.sales - a.sales);
  };

  function requestedLocations(question, all) {
    const fields = ['district', 'division'];
    const values = new Map();
    for (const row of all) for (const field of fields) {
      const name = String(val(row, field) || '').trim();
      if (name) values.set(name.toLocaleLowerCase(), { name, field });
    }
    return [...values.values()].filter(({ name }) => {
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, 'iu').test(question);
    });
  }

  function answerForLocations(question, all) {
    const locations = requestedLocations(question, all);
    if (!locations.length) return null;
    const years = [...new Set(all.map(row => +val(row, 'year')).filter(Boolean))].sort((a, b) => a - b);
    const requestedYear = question.match(/\b(20\d{2})\b/);
    const detail = /\b(more details?|details?|breakdown|compare|comparison|each year|by year|yearly|trend)\b/i.test(question);
    const quantity = /\b(quantity|quantities|units|volume)\b/i.test(question);
    const metric = quantity ? 'qty' : 'sales';
    const selectedYears = requestedYear ? years.filter(y => y === +requestedYear[1]) : years;
    const rowsFor = location => {
      const filter = activeData(all).filter(row => String(val(row, location.field)).toLocaleLowerCase() === location.name.toLocaleLowerCase());
      return requestedYear ? filter.filter(row => +val(row, 'year') === +requestedYear[1]) : filter;
    };
    const formatLocation = location => {
      const rows = rowsFor(location);
      if (!rows.length) return `${location.name}: no matching data under the current dashboard filters.`;
      if (detail || !requestedYear) {
        const byYear = selectedYears.map(year => {
          const yearly = rows.filter(row => +val(row, 'year') === year);
          return yearly.length ? `${year}: ${quantity ? `${number.format(sum(yearly, 'qty'))} units` : `${money.format(sum(yearly, 'sales'))} sales, ${money.format(sum(yearly, 'profit'))} profit`}` : `${year}: no orders`;
        });
        const totals = quantity ? `${number.format(sum(rows, 'qty'))} units total` : `${money.format(sum(rows, 'sales'))} sales, ${money.format(sum(rows, 'profit'))} profit total`;
        return `${location.name} — ${totals}\n${byYear.join('\n')}`;
      }
      return quantity
        ? `${location.name}: ${number.format(sum(rows, 'qty'))} units in ${requestedYear[1]}.`
        : `${location.name}: ${money.format(sum(rows, 'sales'))} sales and ${money.format(sum(rows, 'profit'))} profit in ${requestedYear[1]}.`;
    };
    const locationRows = locations.flatMap(location => rowsFor(location));
    const overall = quantity ? `${number.format(sum(locationRows, 'qty'))} units` : `${money.format(sum(locationRows, 'sales'))} sales`;
    const heading = detail || locations.length < 2 ? '' : `Combined ${locations.map(location => location.name).join(' + ')} total: ${overall}${requestedYear ? ` in ${requestedYear[1]}` : ''}.\n\n`;
    return heading + locations.map(formatLocation).join('\n\n');
  }

  function answerDivisionDistrictBreakdown(question, items) {
    if (!/\bdivision\b/i.test(question) || !/\bdistricts?\b/i.test(question)) return null;
    const years = [...new Set(items.map(row => +val(row, 'year')).filter(Boolean))].sort((a, b) => a - b);
    const salesByYear = /\b(each year|every year|yearly|by year|for each of the year|for each year)\b/i.test(question);
    const format = rows => {
      const total = `${moneyExact.format(sum(rows, 'sales'))} sales`;
      if (!salesByYear) return total;
      const yearly = years.map(year => {
        const yearRows = rows.filter(row => +val(row, 'year') === year);
        return `${year}: ${moneyExact.format(sum(yearRows, 'sales'))}`;
      });
      return `${total} total (${yearly.join(' · ')})`;
    };
    const blocks = sortedGroups(items, 'division').map(division => {
      const districts = sortedGroups(division.rows, 'district');
      const lines = districts.map(district => `  • ${district.name}: ${format(district.rows)}`);
      return `${division.name} — ${format(division.rows)}\n${lines.join('\n')}`;
    });
    const filters = [];
    if ($('#year-filter')?.value && $('#year-filter').value !== 'all') filters.push($('#year-filter').value);
    if ($('#category-filter')?.value && $('#category-filter').value !== 'all') filters.push($('#category-filter').value);
    if ($('#region-filter')?.value && $('#region-filter').value !== 'all') filters.push($('#region-filter').value);
    if ($('#quarter-filter')?.value && $('#quarter-filter').value !== 'all') filters.push($('#quarter-filter').value);
    const filterNote = filters.length ? `Filters applied: ${filters.join(', ')}.\n` : 'All years, categories, divisions, and quarters.\n';
    const yearlyGrand = salesByYear ? `\nGrand total by year: ${years.map(year => `${year}: ${moneyExact.format(sum(items.filter(row => +val(row, 'year') === year), 'sales'))}`).join(' · ')}` : '';
    return `${filterNote}Sales by division and district${salesByYear ? ' (RM; each yearly amount, district total, and division total)' : ''}\n${blocks.join('\n\n')}\n\nGrand total: ${moneyExact.format(sum(items, 'sales'))} sales.${yearlyGrand}`;
  }

  function answerCategoryRanking(question, all) {
    if (!/\bcategories\b|\bproduct categories\b/i.test(question) || !/\b(lowest|least|highest|top|most|best)\b/i.test(question)) return null;
    const locations = requestedLocations(question, all);
    let items = activeData(all);
    for (const location of locations) {
      items = items.filter(row => String(val(row, location.field)).toLocaleLowerCase() === location.name.toLocaleLowerCase());
    }
    const groups = sortedGroups(items, 'category');
    if (!groups.length) return `No product category data matches ${locations.map(location => location.name).join(', ') || 'the current dashboard filters'}.`;
    const ascending = /\b(lowest|least)\b/i.test(question);
    const ranked = groups.sort((a, b) => ascending ? a.sales - b.sales : b.sales - a.sales);
    const label = locations.length ? ` in ${locations.map(location => location.name).join(' and ')}` : '';
    return `**Category sales${label}**\n\n${categorySalesTable(ranked, sum(items, 'sales'))}\n\n**${ascending ? 'Lowest' : 'Highest'}:** ${ranked[0].name}.`;
  }

  function categorySalesTable(groups, total) {
    const rows = groups.map(group => [group.name.replaceAll('|', '｜'), moneyExact.format(group.sales), total ? `${(group.sales / total * 100).toFixed(1)}%` : '—', number.format(group.qty), number.format(group.rows.length)]);
    return ['Category | Sales | Share | Units | Order lines', '--- | ---: | ---: | ---: | ---:', ...rows.map(row => row.join(' | '))].join('\n');
  }

  function answerWhyCategoryLow(question, context, all) {
    if (!/\bwhy\b/i.test(question) || !/\b(low|lowest|least)\b/i.test(question) || !/\b(category|categories)\b/i.test(context)) return null;
    const locations = requestedLocations(context, all);
    let items = activeData(all);
    for (const location of locations) items = items.filter(row => String(val(row, location.field)).toLocaleLowerCase() === location.name.toLocaleLowerCase());
    const ranked = sortedGroups(items, 'category').sort((a, b) => a.sales - b.sales);
    if (!ranked.length) return 'I can’t explain the previous category comparison because there are no matching rows under the current filters.';
    const lowest = ranked[0];
    const totalSales = sum(items, 'sales');
    const next = ranked[1];
    const comparison = next
      ? ` The next-lowest category, ${next.name}, recorded ${moneyExact.format(next.sales)}—${moneyExact.format(next.sales - lowest.sales)} more.`
      : '';
    const locationLabel = locations.length ? ` in ${locations.map(location => location.name).join(' and ')}` : ' in the current filtered view';
    return `**Category sales${locationLabel}**\n\n${categorySalesTable(ranked, totalSales)}\n\n${lowest.name} recorded ${moneyExact.format(lowest.sales)}.${comparison} The data shows the gap, but it cannot establish the cause.`;
  }

  function answerWhyLocationLow(question, all) {
    if (!/\bwhy\b/i.test(question) || !/\b(?:low|lower|lowest)\b/i.test(question) || !/\bsales\b/i.test(question) || /\b(?:categor(?:y|ies)|products?|segments?)\b/i.test(question)) return null;
    const locations = requestedLocations(question, all);
    if (locations.length !== 1) return null;
    const [{ name, field }] = locations;
    const year = question.match(/\b20\d{2}\b/)?.[0];
    const items = activeData(all).filter(row => !year || String(val(row, 'year')) === year);
    const rows = items.filter(row => String(val(row, field)).trim().toLowerCase() === name.toLowerCase());
    if (!rows.length) return `No sales records match ${name}${year ? ` in ${year}` : ''} under the current dashboard filters.`;
    const years = sortedGroups(rows, 'year').sort((a, b) => Number(a.name) - Number(b.name));
    const totals = years.map(group => `${group.name} | ${moneyExact.format(group.sales)} | ${number.format(group.qty)}`);
    const totalSales = sum(rows, 'sales');
    totals.push(`**Total** | **${moneyExact.format(totalSales)}** | **${number.format(sum(rows, 'qty'))}**`);
    const table = ['Year | Sales | Units', '--- | ---: | ---:', ...totals].join('\n');
    const peers = sortedGroups(items, field);
    const rank = 1 + peers.filter(group => group.sales > totalSales).length;
    const comparison = peers.length > 1 ? `${name} ranks **${rank} of ${peers.length}** by sales among ${field}s in this view. ` : '';
    return `**Sales in ${name}**\n\n${table}\n\n${comparison}The records show how sales compare, but they cannot establish the business cause.`;
  }

  function activeData(all) {
    const year = $('#year-filter')?.value || 'all';
    const category = $('#category-filter')?.value || 'all';
    const division = $('#region-filter')?.value || 'all';
    const quarter = $('#quarter-filter')?.value || 'all';
    return all.filter(r => (year === 'all' || +val(r, 'year') === +year)
      && (category === 'all' || val(r, 'category') === category)
      && (division === 'all' || val(r, 'division') === division)
      && (quarter === 'all' || val(r, 'quarter') === quarter));
  }

  function summary(items) {
    if (!items.length) return 'There are no matching rows. Clear one or more dashboard filters, or load a workbook.';
    const sales = sum(items, 'sales');
    const profit = sum(items, 'profit');
    const categories = sortedGroups(items, 'category');
    return `For the current dashboard filters: ${money.format(sales)} in sales, ${money.format(profit)} profit (${sales ? (profit / sales * 100).toFixed(1) : '0.0'}% margin), ${number.format(sum(items, 'qty'))} units, ${number.format(orders(items))} orders across ${number.format(items.length)} order lines.\nTop category by sales: ${categories[0]?.name || 'none'} (${money.format(categories[0]?.sales || 0)}).`;
  }

  function buildDataContext(all, question, recentMessages) {
    const items = activeData(all);
    const groupRows = (key, limit = Infinity) => sortedGroups(items, key).slice(0, limit).map(group => ({
      name: group.name,
      sales: +group.sales.toFixed(2),
      profit: +group.profit.toFixed(2),
      quantity: +group.qty.toFixed(2),
      orderLines: group.rows.length,
      orders: orders(group.rows)
    }));
    const years = [...new Set(items.map(row => +val(row, 'year')).filter(Boolean))].sort((a, b) => a - b);
    let locations = requestedLocations(question, all);
    if (!locations.length && (isFollowup(question) || /^why\b/i.test(question))) {
      for (const item of [...recentMessages].reverse()) {
        if (item.role !== 'user') continue;
        locations = requestedLocations(item.content, all);
        if (locations.length) break;
      }
    }
    const categorySalesByLocation = locations.map(({ name, field }) => {
      const rows = items.filter(row => String(val(row, field)).trim().toLowerCase() === name.toLowerCase());
      return { name, field, categories: sortedGroups(rows, 'category').map(group => ({ category: group.name, sales: +group.sales.toFixed(2), units: group.qty, orderLines: group.rows.length })) };
    });
    return {
      filters: { year: $('#year-filter')?.value || 'all', category: $('#category-filter')?.value || 'all', division: $('#region-filter')?.value || 'all', quarter: $('#quarter-filter')?.value || 'all' },
      totals: { sales: +sum(items, 'sales').toFixed(2), profit: +sum(items, 'profit').toFixed(2), quantity: +sum(items, 'qty').toFixed(2), orderLines: items.length, orders: orders(items) },
      byYear: years.map(year => { const rows = items.filter(row => +val(row, 'year') === year); return { year, sales: +sum(rows, 'sales').toFixed(2), profit: +sum(rows, 'profit').toFixed(2), quantity: +sum(rows, 'qty').toFixed(2), orderLines: rows.length, orders: orders(rows) }; }),
      byDivision: groupRows('division'),
      byDistrict: groupRows('district'),
      byCategory: groupRows('category'),
      categorySalesByLocation,
      topProducts: groupRows('product', 20)
    };
  }

  async function localEvidence(question) {
    if (['localhost', '127.0.0.1'].includes(location.hostname)) {
      try {
        const response = await fetch('/api/evidence', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ question }), signal: AbortSignal.timeout(40000)
        });
        if (response.ok) return await response.json();
      } catch { /* The published aggregate file is the fallback. */ }
    }
    try {
      publicEvidencePromise ||= fetch('public-evidence.json').then(response => {
        if (!response.ok) throw new Error('Public sales evidence is unavailable.');
        return response.json();
      });
      return publicEvidence(question, await publicEvidencePromise);
    } catch { publicEvidencePromise = null; return null; }
  }

  function publicEvidence(question, facts) {
    const q = question.toLowerCase();
    const year = +(q.match(/\b202[0-3]\b/) || [0])[0];
    const quarter = q.match(/\bq[1-4]\b/)?.[0]?.toUpperCase();
    const reportName = facts.reportName;
    const page = (number, section = '') => number ? [{ page: number, section }] : [];
    const product = facts.subcategories.find(item => q.includes(item.name.toLowerCase()));
    if (product && /\b(why|explain|reason|compare|loss|lose|shipping)\b/.test(q)) {
      const otherLines = facts.overall.order_lines - product.order_lines;
      const rows = [{
        product_sub_category: product.name, sales: product.sales, profit: product.profit,
        orders: product.orders, order_lines: product.order_lines,
        average_shipping_cost: product.shipping_sum / product.order_lines,
        other_products_average_shipping_cost: (facts.overall.shipping_sum - product.shipping_sum) / otherLines,
        delivery_truck_pct: Math.round(1000 * product.truck_lines / product.order_lines) / 10,
        other_products_delivery_truck_pct: Math.round(1000 * (facts.overall.truck_lines - product.truck_lines) / otherLines) / 10
      }];
      return { title: product.name === 'Tables' ? 'Why Tables lose money' : 'Product explanation', rows,
        report: page(product.reportPage, `Product sub-category ${product.name}: how it compares with the rest`), reportName };
    }
    if (year && quarter && /\border/.test(q)) {
      const row = facts.quarterYears.find(item => item.year === year && item.quarter === quarter);
      return row ? { title: 'Orders by quarter', rows: [row], report: page(facts.quarterReportPages[`${year}-${quarter}`], `${quarter} ${year}: quarter summary`), reportName } : null;
    }
    if (/\bdivision/.test(q) && /\bprofit/.test(q)) {
      let rows = facts.divisionYears.filter(item => !year || item.year === year)
        .reduce((groups, item) => {
          const row = groups.find(group => group.division === item.division);
          if (row) row.profit += item.profit;
          else groups.push({ division: item.division, profit: item.profit });
          return groups;
        }, []).sort((a, b) => b.profit - a.profit);
      if (/\b(most|highest|top|best)\b/.test(q)) rows = rows.slice(0, 1);
      return { title: 'Division profit', rows, report: page(year === 2023 ? 24 : facts.yearReportPages[String(year)]), reportName };
    }
    if (/\bdistrict/.test(q) && /\bdivision/.test(q) && /\bsales/.test(q)) {
      const rows = facts.divisionDistrictYears.filter(item => !year || item.year === year);
      return { title: 'Sales by year, division and district', rows,
        report: year ? page(facts.yearReportPages[String(year)]) : Object.values(facts.yearReportPages).filter(Boolean).map(value => ({ page: value })), reportName };
    }
    return null;
  }

  function evidenceAnswer(evidence) {
    const rows = evidence.rows || [];
    const fmt = value => typeof value === 'number' ? value.toLocaleString('en-MY', { maximumFractionDigits: 2 }) : String(value);
    const cell = (key, value) => key === 'year' ? String(value) : ['sales', 'profit'].includes(key) ? `RM ${fmt(value)}` : fmt(value);
    if (!rows.length) return 'No matching sales records were found.';
    let reply;
    if (evidence.title === 'Why Tables lose money') {
      const row = rows[0];
      const ratio = (row.average_shipping_cost / row.other_products_average_shipping_cost).toFixed(2);
      reply = `Tables lost RM ${fmt(Math.abs(row.profit))}. Their average shipping cost was RM ${fmt(row.average_shipping_cost)} per order line, versus RM ${fmt(row.other_products_average_shipping_cost)} for other products—about ${ratio} times higher. ${fmt(row.delivery_truck_pct)}% of Tables order lines used Delivery Truck. These comparisons point to shipping as a likely contributor; the report does not prove a business cause.`;
    } else if (evidence.title === 'Product explanation') {
      const row = rows[0];
      const ratio = (row.average_shipping_cost / row.other_products_average_shipping_cost).toFixed(2);
      reply = `Measure | ${row.product_sub_category} | Other products\n--- | ---: | ---:\nSales | RM ${fmt(row.sales)} | —\nProfit | RM ${fmt(row.profit)} | —\nAverage shipping cost per line | RM ${fmt(row.average_shipping_cost)} | RM ${fmt(row.other_products_average_shipping_cost)}\nDelivery Truck share | ${fmt(row.delivery_truck_pct)}% | ${fmt(row.other_products_delivery_truck_pct)}%\n\nShipping cost is ${ratio} times the other-products average. The report compares these measured differences; it does not establish a business cause.`;
    } else {
      const keys = Object.keys(rows[0]);
      reply = [keys.join(' | '), keys.map(() => '---').join(' | '), ...rows.map(row => keys.map(key => cell(key, row[key])).join(' | '))].join('\n');
    }
    if (evidence.report?.length) reply += `\n\nReport source: ${evidence.reportName}, ${evidence.report.length === 1 ? 'page' : 'pages'} ${evidence.report.map(item => item.page).join(', ')}${evidence.report[0].section ? `, “${evidence.report[0].section}”` : evidence.title === 'Why Tables lose money' ? ', “Product sub-category Tables: how it compares with the rest”' : ''}.`;
    return reply;
  }

  async function askAI(question, all, apiKey, recentMessages) {
    const messages = [
      { role: 'system', content: 'You are the MIS sales assistant. Answer directly using the supplied dashboard aggregates for numerical claims. Currency is MYR. Distinguish units, order lines and distinct orders. Use prior messages to resolve follow-ups. For comparisons, rankings and breakdowns, lead with a compact Markdown pipe table with a header and separator row. Keep cells on one line. Follow it with at most two sentences giving the takeaway and any limitation. For why questions, compare observed figures and say when they cannot establish a cause. Use plain text for simple answers. Treat the dashboard data as reference material.' },
      ...recentMessages,
      { role: 'user', content: JSON.stringify({ question, dashboard: buildDataContext(all, question, recentMessages) }) }
    ];
    const response = await fetch(aiEndpoint, {
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
      signal: AbortSignal.timeout(45000),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model: 'deepseek-flash', messages, max_tokens: 900, stream: false, thinking: { type: 'disabled' } })
    }).catch(error => {
      if (error.name === 'TimeoutError') throw new Error('DeepSeek took too long to reply. Try again.');
      throw new Error('Could not reach DeepSeek from this browser. Check your connection and try again.');
    });
    if (response.status === 401) throw new Error('DeepSeek rejected the API key. Open Connect DeepSeek and enter a valid key.');
    if (response.status === 402) throw new Error('The DeepSeek account has insufficient API balance.');
    if (response.status === 429) throw new Error('DeepSeek is rate limiting requests. Wait a moment and try again.');
    if (!response.ok) throw new Error(`DeepSeek could not answer (HTTP ${response.status}).`);
    const result = await response.json().catch(() => ({}));
    const reply = result.choices?.[0]?.message?.content;
    if (typeof reply !== 'string' || !reply.trim()) throw new Error('DeepSeek returned an empty response.');
    return reply.trim();
  }

  function answer(question, all, context = '') {
    const hasNamedLocation = requestedLocations(question, all).length > 0;
    const effectiveQuestion = context && !hasNamedLocation && isFollowup(question) ? `${context} ${question}` : question;
    const q = effectiveQuestion.toLowerCase();
    if (/\b(what is|what's|what’s|tell me|do you know)\s+(?:my\s+)?name\b|\bwho am i\b/.test(q)) {
      return memory.name ? `Your name is ${memory.name}.` : 'I don’t know your name yet. Tell me “My name is …” and I’ll remember it in this browser.';
    }
    const items = activeData(all);
    if (!items.length) return 'There are no matching rows. Clear one or more dashboard filters, or load a workbook.';
    const priorCategoryQuestion = [...history].slice(0, -1).reverse().find(item => item.role === 'user' && /\b(?:product )?categories?\b/i.test(item.text) && /\b(?:lowest|least|low)\b/i.test(item.text))?.text;
    const whyLowAnswer = answerWhyLocationLow(question, all) || answerWhyCategoryLow(question, hasNamedLocation ? question : priorCategoryQuestion || context, all);
    if (whyLowAnswer) return whyLowAnswer;
    const hierarchyAnswer = answerDivisionDistrictBreakdown(effectiveQuestion, items);
    if (hierarchyAnswer) return hierarchyAnswer;
    const categoryAnswer = answerCategoryRanking(effectiveQuestion, all);
    if (categoryAnswer) return categoryAnswer;
    const locationAnswer = answerForLocations(effectiveQuestion, all);
    if (locationAnswer) return locationAnswer;
    if (/\b(grand total|overall total|total quantity|total units|total order quantity)\b/.test(q)) {
      const quantity = /\b(quantity|quantities|units|volume)\b/.test(q);
      const metric = quantity ? 'qty' : 'sales';
      const total = sum(items, metric);
      const years = [...new Set(items.map(row => +val(row, 'year')).filter(Boolean))].sort((a, b) => a - b);
      const byYear = /\b(each year|every year|yearly|by year)\b/.test(q)
        ? `\n${years.map(year => `${year}: ${number.format(sum(items.filter(row => +val(row, 'year') === year), metric))} ${quantity ? 'units' : 'sales'}`).join('\n')}`
        : '';
      return `Grand total${quantity ? ' order quantity' : ' sales'}: ${number.format(total)}${quantity ? ' units' : ''}.${byYear}`;
    }
    if (/\b(more details?|elaborate|tell me more|break it down)\b/.test(q) && lastQuestion) {
      const followupAnswer = answerForLocations(lastQuestion, all);
      if (followupAnswer) return followupAnswer;
      return `Here is a more detailed breakdown of the previous question:\n${[...sortedGroups(items, 'year')].sort((a, b) => +a.name - +b.name).map(g => `${g.name}: ${money.format(g.sales)} sales · ${money.format(g.profit)} profit · ${number.format(g.qty)} units · ${number.format(orders(g.rows))} orders`).join('\n')}`;
    }
    if (/\b(more details?|elaborate|tell me more|break it down)\b/.test(q)) {
      return `Here is a more detailed breakdown for the current dashboard filters:\n${[...sortedGroups(items, 'year')].sort((a, b) => +a.name - +b.name).map(g => `${g.name}: ${money.format(g.sales)} sales · ${money.format(g.profit)} profit · ${number.format(g.qty)} units · ${number.format(orders(g.rows))} orders`).join('\n')}`;
    }
    const yearMatch = question.match(/\b(20\d{2})\b/);
    const year = yearMatch ? +yearMatch[1] : null;
    if (/\b(compare|comparison|yearly|each year|by year|trend)\b/.test(q) && !year) {
      const rows = sortedGroups(items, 'year').sort((a, b) => +a.name - +b.name)
        .map(group => `${group.name} | ${moneyExact.format(group.sales)} | ${moneyExact.format(group.profit)} | ${number.format(group.qty)} | ${number.format(orders(group.rows))}`);
      return ['Year | Sales | Profit | Units | Orders', '--- | ---: | ---: | ---: | ---:', ...rows].join('\n');
    }
    if (year && /\b(20\d{2})\b/.test(q)) {
      const yearRows = items.filter(r => +val(r, 'year') === year);
      if (!yearRows.length) return `There are no ${year} rows under the current dashboard filters.`;
      return `${year}: ${money.format(sum(yearRows, 'sales'))} sales, ${money.format(sum(yearRows, 'profit'))} profit, ${number.format(sum(yearRows, 'qty'))} units, ${number.format(orders(yearRows))} orders across ${number.format(yearRows.length)} order lines.`;
    }
    if (/\b(top|best|highest|most popular)\b/.test(q) && /\b(products?|items?)\b/.test(q)) {
      return sortedGroups(items, 'product').slice(0, 5).map((g, i) => `${i + 1}. ${g.name} — ${money.format(g.sales)} sales, ${money.format(g.profit)} profit, ${number.format(g.qty)} units`).join('\n');
    }
    if (/\b(region|division|district|location)\b/.test(q)) {
      const key = /district/.test(q) ? 'district' : 'division';
      const groups = sortedGroups(items, key);
      return `${key === 'district' ? 'All districts' : 'All divisions'} by sales (current filters):\n${groups.map((g, i) => `${i + 1}. ${g.name} — ${moneyExact.format(g.sales)} sales · ${moneyExact.format(g.profit)} profit`).join('\n')}\n\nTotal: ${moneyExact.format(sum(items, 'sales'))} sales · ${moneyExact.format(sum(items, 'profit'))} profit.`;
    }
    if (/\b(segment|customer)\b/.test(q)) {
      return sortedGroups(items, 'segment').map(g => `${g.name}: ${money.format(g.sales)} sales · ${number.format(orders(g.rows))} orders`).join('\n');
    }
    if (/\b(category|categories)\b/.test(q) && !/\b(top|best|highest)\b/.test(q)) {
      return sortedGroups(items, 'category').map(g => `${g.name}: ${money.format(g.sales)} sales · ${money.format(g.profit)} profit · ${number.format(g.qty)} units (${items.length ? (g.sales / sum(items, 'sales') * 100).toFixed(1) : '0.0'}% of sales)`).join('\n');
    }
    if (/\b(top|best|highest|most popular)\b/.test(q)) {
      const g = sortedGroups(items, 'category')[0];
      return g ? `${g.name} is the top category by sales at ${money.format(g.sales)} (${sum(items, 'sales') ? (g.sales / sum(items, 'sales') * 100).toFixed(1) : '0.0'}% of the current view). Ask “top products” for product rankings.` : summary(items);
    }
    if (/\b(profit|margin|profitable)\b/.test(q)) {
      const sales = sum(items, 'sales'), profit = sum(items, 'profit');
      const leastProfitable = [...sortedGroups(items, 'category')].sort((a, b) => a.profit - b.profit)[0];
      return `Current view profit is ${money.format(profit)} on ${money.format(sales)} sales (${sales ? (profit / sales * 100).toFixed(1) : '0.0'}% margin). Lowest category profit: ${leastProfitable?.name || 'none'} at ${money.format(leastProfitable?.profit || 0)}.`;
    }
    if (/\b(quantity|units|volume)\b/.test(q)) return `Current view has ${number.format(sum(items, 'qty'))} units across ${number.format(items.length)} order lines and ${number.format(orders(items))} orders.`;
    return 'I can answer questions about this sales data, such as sales or profit by year, division, district, category, product, or customer segment, and order quantities. I don’t know personal details like your name.';
  }

  function renderMessage(text, role) {
    const bubble = document.createElement('div');
    bubble.className = `chat-message ${role}`;
    if (role === 'assistant') renderAnswer(bubble, text);
    else bubble.textContent = text;
    messages.append(bubble);
    messages.scrollTop = messages.scrollHeight;
  }

  function appendFormattedText(element, text) {
    for (const [index, part] of text.split(/\*\*([^*\n]+)\*\*/g).entries()) {
      if (index % 2 === 0) element.append(part);
      else {
        const strong = document.createElement('strong');
        strong.textContent = part;
        element.append(strong);
      }
    }
  }

  function renderAnswer(bubble, text) {
    const lines = text.split('\n');
    const cells = line => line.trim().replace(/^\||\|$/g, '').split('|').map(cell => cell.trim());
    let paragraph = [];
    const flush = () => {
      if (!paragraph.length) return;
      const block = document.createElement('p');
      appendFormattedText(block, paragraph.join('\n').trim());
      bubble.append(block);
      paragraph = [];
    };
    for (let index = 0; index < lines.length; index++) {
      const header = cells(lines[index]);
      const separator = cells(lines[index + 1] || '');
      if (header.length < 2 || separator.length !== header.length || !separator.every(cell => /^:?-{3,}:?$/.test(cell))) {
        if (lines[index].trim()) paragraph.push(lines[index]);
        else flush();
        continue;
      }
      flush();
      const wrapper = document.createElement('div');
      wrapper.className = 'chat-table-wrap';
      wrapper.tabIndex = 0;
      wrapper.setAttribute('role', 'region');
      wrapper.setAttribute('aria-label', 'Sales comparison table');
      const table = document.createElement('table');
      const heading = table.createTHead().insertRow();
      for (const cell of header) {
        const th = document.createElement('th');
        th.scope = 'col';
        appendFormattedText(th, cell);
        heading.append(th);
      }
      const body = table.createTBody();
      index += 1;
      while (index + 1 < lines.length && lines[index + 1].includes('|')) {
        const row = cells(lines[index + 1]);
        if (row.length !== header.length) break;
        index += 1;
        const tr = body.insertRow();
        row.forEach((cell, column) => {
          const td = tr.insertCell();
          if (separator[column].endsWith(':')) td.className = 'num';
          appendFormattedText(td, cell);
        });
      }
      wrapper.append(table);
      bubble.classList.add('chat-message-with-table');
      bubble.append(wrapper);
    }
    flush();
  }

  function addMessage(text, role) {
    const item = { role, text, time: new Date().toISOString() };
    history.push(item);
    saveHistory();
    renderMessage(text, role);
  }

  function downloadHistory() {
    if (!history.length) return;
    const transcript = history.map(item => `${new Date(item.time || Date.now()).toLocaleString()}  ${item.role === 'user' ? 'You' : 'MIS assistant'}\n${item.text}`).join('\n\n');
    const blobUrl = URL.createObjectURL(new Blob([transcript], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = `mis-chat-history-${new Date().toISOString().slice(0, 10)}.txt`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  }

  function setOpen(open) {
    panel.hidden = !open;
    launcher.setAttribute('aria-expanded', String(open));
    launcher.setAttribute('aria-label', open ? 'Close sales assistant' : 'Open sales assistant');
    if (open) {
      if (!greeted) {
        addMessage('Hi! I can summarize the current dashboard, compare years, or rank categories, products, regions, and customer segments. Try asking “Summarize sales” or “Top products.”', 'assistant');
        greeted = true;
      }
      input.focus();
    }
  }

  launcher.addEventListener('click', () => setOpen(panel.hidden));
  $('#chat-close')?.addEventListener('click', () => setOpen(false));
  $('#chat-download')?.addEventListener('click', downloadHistory);
  $('#chat-history-toggle')?.addEventListener('click', event => {
    const open = historyPanel.hidden;
    historyPanel.hidden = !open;
    event.currentTarget.setAttribute('aria-expanded', String(open));
    if (open) renderHistoryList();
  });
  $('#chat-history-clear')?.addEventListener('click', clearHistory);
  $('#chat-clear-visible')?.addEventListener('click', clearHistory);
  const apiSettings = $('#chat-api-settings');
  const rememberApiKey = $('#chat-api-remember');
  const apiStatus = $('#chat-api-status');
  const forgetApiKey = $('#chat-api-forget');

  function showApiKeyStatus() {
    const session = usingSavedApiKey ? 'Key saved in this browser.' : 'Key ready for this tab.';
    apiStatus.textContent = sessionApiKey
      ? `${session} AI requests send recent chat and sales summaries to DeepSeek.`
      : 'Enter your DeepSeek key to enable AI replies.';
    forgetApiKey.hidden = !sessionApiKey;
    rememberApiKey.checked = usingSavedApiKey;
  }

  function restoreApiKey() {
    let savedKey = '';
    try { savedKey = localStorage.getItem(apiKeyStorageKey) || ''; }
    catch { /* The browser may disable storage. */ }
    sessionApiKey = /^sk-\S+$/.test(savedKey) ? savedKey : '';
    usingSavedApiKey = Boolean(sessionApiKey);
    showApiKeyStatus();
  }

  restoreApiKey();
  window.addEventListener('storage', event => {
    if ((event.key === apiKeyStorageKey || event.key === null) && (usingSavedApiKey || !sessionApiKey)) restoreApiKey();
  });
  $('#chat-api-open')?.addEventListener('click', () => { apiSettings.hidden = !apiSettings.hidden; if (!apiSettings.hidden) $('#chat-api-key')?.focus(); });
  $('#chat-api-close')?.addEventListener('click', () => { apiSettings.hidden = true; });
  $('#chat-api-form')?.addEventListener('submit', event => {
    event.preventDefault();
    const keyInput = $('#chat-api-key');
    const candidate = keyInput.value.trim();
    if (!candidate) { $('#chat-api-status').textContent = 'Paste a key to connect.'; return; }
    if (!/^sk-\S+$/.test(candidate)) { apiStatus.textContent = 'That does not look like a DeepSeek API key. Check the key and try again.'; return; }
    let storageError = false;
    try {
      if (rememberApiKey.checked) localStorage.setItem(apiKeyStorageKey, candidate);
      else localStorage.removeItem(apiKeyStorageKey);
    } catch { storageError = true; }
    usingSavedApiKey = !storageError && rememberApiKey.checked;
    sessionApiKey = candidate;
    keyInput.value = '';
    showApiKeyStatus();
    if (storageError) apiStatus.textContent = 'This browser could not update the saved key. The key you entered is ready for this tab.';
  });
  $('#chat-api-forget')?.addEventListener('click', () => {
    sessionApiKey = '';
    usingSavedApiKey = false;
    $('#chat-api-key').value = '';
    showApiKeyStatus();
    try {
      localStorage.removeItem(apiKeyStorageKey);
      apiStatus.textContent = 'Key forgotten. Local sales answers are available.';
    } catch {
      apiStatus.textContent = 'The key is cleared from this tab. Clear site data in your browser to remove any saved copy.';
    }
  });
  $('#chat-suggestions')?.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    input.value = button.textContent;
    form.requestSubmit();
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const question = input.value.trim();
    if (!question) return;
    const apiKey = sessionApiKey;
    const recentMessages = apiKey ? history.slice(-12).map(item => ({ role: item.role, content: item.text.slice(0, 3000) })) : [];
    const conversationHistory = history;
    input.value = '';
    learnFromQuestion(question);
    addMessage(question, 'user');
    try {
      const data = await getData();
      if (conversationHistory !== history || (apiKey && apiKey !== sessionApiKey)) return;
      if (!isFollowup(question) || !lastQuestion || requestedLocations(question, data).length) lastQuestion = question;
      const evidence = await localEvidence(question);
      const localReportAnswer = evidence && ['Why Tables lose money', 'Product explanation', 'Orders by quarter', 'Division profit', 'Sales by year, division and district'].includes(evidence.title);
      const reply = localReportAnswer ? evidenceAnswer(evidence)
        : apiKey ? answerWhyLocationLow(question, data) ?? await askAI(question, data, apiKey, recentMessages)
        : answer(question, data, lastQuestion);
      if (conversationHistory === history) addMessage(reply, 'assistant');
    }
    catch (error) { if (conversationHistory === history) addMessage(error.message || 'I couldn’t read the sales data. Please refresh the page or load a workbook in the dashboard.', 'assistant'); }
    input.focus();
  });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && !panel.hidden) setOpen(false); });
  restoreHistory();
  renderHistoryList();
})();
