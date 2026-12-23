// Timothy's AIs: who they are, what each one is doing, and what deserves his attention first.
// It is all worked out from the shared board (see board.js) and this device's own copy of the queues.
// Nothing is made up: an AI that has posted nothing is on standby and says so.
// There is no page or storage code in this file, so tests/ can run it in Node as well.
(root => {
  const Board = typeof module === 'object' && module.exports ? require('./board.js') : root.Board;

  /* ---------- the front screen's six domains ---------- */
  const DOMAINS = [
    { id: 'game-forge', label: 'GAME FORGE', sub: 'elemental bastions \u00b7 v68', color: '#ff6fb5' },
    { id: 'real-estate', label: 'REAL ESTATE', sub: 'leads \u00b7 listings \u00b7 site', color: '#ff2bf0' },
    { id: 'trading-desk', label: 'TRADING DESK', sub: 'kalshi \u00b7 quant \u00b7 research', color: '#ff8a1f' },
    { id: 'memory-cortex', label: 'MEMORY CORTEX', sub: 'notes \u00b7 skills \u00b7 briefs', color: '#2ee6ff' },
    { id: 'content-studio', label: 'CONTENT STUDIO', sub: 'bible \u00b7 math \u00b7 reels', color: '#a6ff3d' },
    { id: 'comm', label: 'COMM', sub: 'mail \u00b7 messages \u00b7 voice', color: '#9d6bff' },
  ];
  // A project says where it belongs with "domain" in projects.json. One that doesn't is placed by its words, first match first.
  const HINTS = [
    ['game-forge', /\b(games?|gameplay|roblox|unity|unreal|blender|characters?|combat|wars?|forge|bastions?|playtest)\b/],
    ['real-estate', /\b(real ?estate|realtor|listings?|propert(y|ies)|open house|mortgages?)\b/],
    ['trading-desk', /\b(trad(e|es|er|ing)|kalshi|quant|markets?|marketplace|stocks?|flip(per|ping|s)?|invest(ing|ments?)?)\b/],
    ['content-studio', /\b(bible|sermons?|reels?|shorts|videos?|youtube|episodes?|edits?|podcasts?|math|channels?)\b/],
    ['comm', /\b(e-?mails?|inbox|messages?|messaging|newsletters?)\b/],
  ];
  const guess = text => HINTS.find(([, hint]) => hint.test(text.toLowerCase()))?.[0];
  const domainOf = p => DOMAINS.some(d => d.id === p.domain) ? p.domain : guess(p.name) || guess(p.name + ' ' + p.notes + ' ' + p.next) || 'memory-cortex';

  /* ---------- the ten robots ----------
     key: the name app.js uses for the three it can hand a task to. home: the domains it always belongs to. */
  const ROBOTS = [
    { id: 'jarvis', name: 'Jarvis', short: 'JARVIS', runsOn: 'Grok', key: 'grok', color: '#2ee6ff', home: ['comm', 'memory-cortex'], role: 'Runs the content channels and their schedules, and answers you here.' },
    { id: 'claude', name: 'Claude Max', short: 'CLAUDE MAX', runsOn: 'Claude', key: 'claude', color: '#ff9a3d', home: [], role: 'Builds the games, the characters and the heavy code.' },
    { id: 'chatgpt', name: 'ChatGPT / Codex', short: 'CHATGPT', runsOn: 'ChatGPT', key: 'gpt', color: '#4dffa6', home: [], role: 'Builds the apps, tests the characters and plans what comes next.' },
    { id: 'real-estate-leads', name: 'Real Estate Leads', short: 'RE LEADS', runsOn: '', color: '#ff2bf0', home: ['real-estate'], role: 'Finds real estate leads and keeps the follow-ups moving.' },
    { id: 'marketplace-flipper', name: 'Marketplace Flipper', short: 'FLIPPER', runsOn: '', color: '#ffe14d', home: ['trading-desk'], role: 'Looks for underpriced things to buy and sell on.' },
    { id: 'kalshi-forecaster', name: 'Kalshi Forecaster', short: 'KALSHI', runsOn: '', color: '#6a95ff', home: ['trading-desk'], role: 'Forecasts the odds on Kalshi markets.' },
    { id: 'quant', name: 'Quant', short: 'QUANT', runsOn: '', color: '#b07bff', home: ['trading-desk'], role: 'Builds and tests trading models.' },
    { id: 'trade-research', name: 'Trade Research', short: 'TRADE LAB', runsOn: '', color: '#ff8a1f', home: ['trading-desk'], role: 'Researches a trade before any money goes in.' },
    { id: 'sermon-builder', name: 'Sermon Builder', short: 'SERMONS', runsOn: '', color: '#a6ff3d', home: ['content-studio'], role: 'Outlines and drafts sermons.' },
    { id: 'ai-study-coach', name: 'AI Study Coach', short: 'STUDY', runsOn: '', color: '#ff6fb5', home: ['memory-cortex'], role: 'Plans what to learn next and quizzes you on it.' },
  ];
  /* ---------- the three headquarters ----------
     Every AI belongs to one of them. "office" in its entry on the board says which. Without that it is the company it
     runs on, and for the ones that have not said that either: the desk they were given here. lead: who answers for the office. */
  const OFFICES = [
    { id: 'chatgpt', name: 'ChatGPT HQ', label: 'CHATGPT HQ', color: '#4dffa6', lead: 'chatgpt', runs: /\b(chat ?gpt|codex|open ?ai|gpt)\b/i, desks: ['chatgpt', 'sermon-builder', 'ai-study-coach'] },
    { id: 'claude', name: 'Claude HQ', label: 'CLAUDE HQ', color: '#ff9a3d', lead: 'claude', runs: /\b(claude|anthropic)\b/i, desks: ['claude', 'quant', 'trade-research'] },
    { id: 'grok', name: 'Grok HQ', label: 'GROK HQ', color: '#2ee6ff', lead: 'jarvis', runs: /\b(grok|x ?ai)\b/i, desks: ['jarvis', 'real-estate-leads', 'marketplace-flipper', 'kalshi-forecaster'] },
  ];
  const officeOf = (id, post, runsOn = '') => (OFFICES.find(o => o.id === Board.slug(post?.office || '').replace(/-office$/, '')) || OFFICES.find(o => o.runs.test(runsOn)) || OFFICES.find(o => o.desks.includes(id)) || OFFICES[2]).id;      // a newcomer who says nothing sits with Jarvis, who runs the team
  // The offices with who is in there, the lead first. line: what is going on, in a few words.
  function offices(crew) {
    return OFFICES.map(({ runs, desks, ...o }) => {
      const team = crew.filter(r => r.office === o.id).sort((a, b) => (b.id === o.lead) - (a.id === o.lead)), working = team.filter(r => r.state === 'working').length, asks = team.filter(r => r.beacon).length;
      return { ...o, robots: team, working, asks, line: [working && working + ' working', asks && asks + (asks === 1 ? ' needs you' : ' need you')].filter(Boolean).join(' \u00b7 ') || (team.length ? 'on standby' : 'nobody here yet') };
    }).filter(o => o.robots.length);
  }

  const GROUPS = { Jarvis: 'jarvis', Claude: 'claude', ChatGPT: 'chatgpt' };
  // Which robot an owner's name means: "Grok" is Jarvis, "Codex" is ChatGPT. Timothy is not a robot.
  const robotOf = owner => GROUPS[Board.ownerGroup(owner)] || (/^codex\b/i.test(owner) ? 'chatgpt' : ROBOTS.find(r => r.id === Board.slug(owner))?.id || '');
  const isTimothy = owner => Board.ownerGroup(owner) === 'Timothy';

  /* ---------- what the robots are doing ----------
     world: { shared: the board as read, projects: the board as shown here (see projectsOf), queues: this device's
     copy of the three queues, { jarvis: [], chatgpt: [], claude: [] }, waiting: things on this device that wait in
     a domain, such as { comm: 2 } for two emails }. Without queues, the ones in the file count. */
  function tasksOf(id, { shared, queues }) {
    if (queues?.[id]) return queues[id].map(t => ({ id: t.sid || t.id, title: t.t, project: t.pid || '', status: t.s, here: Board.runningHere(t), robot: id, at: Math.max(t.started || 0, t.finished || 0) }));
    return (shared?.queues?.[id] || shared?.crewQueues?.[id] || []).map(t => ({ id: t.id, title: t.title, project: t.project || '', status: t.status, here: false, robot: id }));
  }
  // Every project as it is shown here. Each says when it was last worked on (worked, 0 when nobody has said), whether it is current and whether it is completed (see board.js).
  function projectsOf({ shared, mine, queues }, now = new Date()) {
    const tasks = [...Board.QUEUES, ...Object.keys(shared?.crewQueues || {})].flatMap(id => tasksOf(id, { shared, queues }));
    return Board.view(shared, mine).map(p => ({ ...p, worked: +Board.lastWorked(p, tasks), current: Board.current(p, now, tasks), completed: Board.completed(p) }));
  }
  const { current } = Board.VIEWS, currentFirst = list => [...list.filter(current), ...list.filter(p => !current(p))];
  // Work goes on in these, unless nobody has touched them for days or everything is done.
  const underWay = p => ['In Progress', 'Active', 'Automated'].includes(p.status) && current(p) && !Board.completed(p);
  const stuck = p => p.status === 'Needs Review' || p.status === 'Blocked';
  const need = p => (p.status === 'Blocked' ? p.blocker || p.next : p.next || p.blocker) || 'ready for you to look at';

  // state: 'working', 'review' (waits for Timothy) or 'standby'. beacon: something of its waits for Timothy, whatever else it is doing.
  function robots(world) {
    const { shared } = world, projects = world.projects || shared?.projects || [], posts = new Map((shared?.agents || []).map(a => [a.id, a]));
    const extra = [...posts.values()].filter(a => !ROBOTS.some(r => r.id === a.id)).map((a, i) => ({ id: a.id, name: a.name || a.id, short: (a.name || a.id).toUpperCase().slice(0, 12).trim(), runsOn: '', color: DOMAINS[i % DOMAINS.length].color, home: [], role: '' }));
    return [...ROBOTS, ...extra].map(r => {
      const post = posts.get(r.id), tasks = tasksOf(r.id, world), having = s => tasks.filter(t => t.status === s);
      const live = having('working'), due = having('review'), next = having('queued'), here = live.filter(t => t.here);
      const mine = currentFirst(projects.filter(p => p.owners.some(o => robotOf(o) === r.id)));
      // A project that is under way with no other AI on it is this one's work, even without a task in its queue.
      const steady = mine.filter(p => p.status !== 'Active' && underWay(p) && p.owners.every(o => isTimothy(o) || robotOf(o) === r.id));
      const review = [
        ...(post?.review ? [{ kind: 'note', id: r.id, text: post.review }] : []),
        ...due.map(t => ({ kind: 'task', id: t.id, text: t.title })),
        ...mine.filter(stuck).map(p => ({ kind: 'project', id: p.id, text: `${p.name}: ${need(p)}` })),
      ];
      // What it says about itself counts, except that this device knows best what it is running itself.
      const state = here.length ? 'working' : post?.status || (live.length || steady.length ? 'working' : review.length ? 'review' : 'standby');
      const silent = !tasks.length && !mine.length && !post?.now && !post?.review && !post?.updated;
      const at = state === 'working' && ((here[0] || live[0])?.project ? projects.find(p => p.id === (here[0] || live[0]).project) : !live.length && !post?.now && steady[0]);
      const doing = state === 'working' ? (here[0] || live[0])?.title || post?.now || (steady[0] ? steady[0].next || steady[0].name : '') : state === 'review' ? review[0]?.text || post?.now || '' : post?.now || '';
      const line = state === 'working' ? (doing || 'Working') + (live.length > 1 ? ` (+${live.length - 1} more)` : '')
        : state === 'review' ? 'Waiting on you: ' + (doing || 'something to review')
        : doing || (next.length ? 'Ready. Next up: ' + next[0].title : silent ? 'On standby. No status posted yet.' : 'On standby.');
      return {
        ...r, name: post?.name || r.name, runsOn: post?.runsOn || r.runsOn, role: post?.role || r.role, office: officeOf(r.id, post, post?.runsOn || r.runsOn),
        state, beacon: state === 'review' || review.length > 0, silent, doing, line,
        project: at ? { id: at.id, name: at.name, pct: Board.progress(at).pct } : null,
        tasks, live, due, next, done: having('done').length, review, projects: mine, updated: post?.updated || '',
      };
    });
  }

  /* ---------- triage: what to look at first ---------- */
  const GO_LIVE = /\b(live|posted|publish(ed)?|ship(ped)?|launch(ed)?|release(d)?|deploy(ed)?|upload(ed)?|premiered?)\b/i;
  // Everything is made and only putting it out is left.
  const shippable = p => { const left = p.steps.filter(s => !s.done); return p.status === 'Ready to Ship' || (!p.blocker && !stuck(p) && !['Queued', 'Completed'].includes(p.status) && left.length > 0 && left.length < p.steps.length && left.every(s => GO_LIVE.test(s.text))); };

  // What waits for Timothy stays in here however old it is, because nobody else can clear it. The current projects come first.
  function triage(world, crew = robots(world)) {
    const projects = currentFirst(world.projects || world.shared?.projects || []), tasks = crew.flatMap(r => r.tasks);
    const item = (p, why) => ({
      kind: 'project', id: p.id, title: p.name, why, domain: domainOf(p), pct: Board.progress(p).pct,
      live: tasks.filter(t => t.project === p.id && t.status === 'working').length, robots: crew.filter(r => r.projects.includes(p)).map(r => r.id),
    });
    const clash = p => p.clash?.length > 0, asks = p => clash(p) || stuck(p), busy = p => tasks.some(t => t.project === p.id && t.status === 'working');
    const review = [
      ...projects.filter(clash).map(p => item(p, 'Changed here and on the shared board. Pick which one counts.')),
      ...projects.filter(p => !clash(p) && stuck(p)).map(p => item(p, need(p))),
      ...crew.flatMap(r => r.review.filter(x => x.kind !== 'project').map(x => ({ kind: x.kind === 'task' ? 'task' : 'robot', id: x.id, title: x.kind === 'task' ? x.text : r.name, why: x.kind === 'task' ? r.name + ' wants you to look at this' : x.text, domain: r.home[0] || 'game-forge', pct: null, live: 0, robots: [r.id] }))),
    ];
    const ready = projects.filter(p => !asks(p) && shippable(p)).map(p => item(p, p.next || p.steps.find(s => !s.done)?.text || 'Ready to go out'));
    const running = projects.filter(p => !asks(p) && !shippable(p) && (underWay(p) || busy(p))).map(p => item(p, tasks.find(t => t.project === p.id && t.status === 'working')?.title || p.next || (p.blocker ? 'Held up: ' + p.blocker : 'No next step set')));
    // Work that belongs to no project on the board still counts as running.
    for (const t of tasks) if (t.status === 'working' && !projects.some(p => p.id === t.project)) { const r = crew.find(r => r.id === t.robot); running.push({ kind: 'task', id: t.id, title: t.title, why: r.name, domain: r.home[0] || 'game-forge', pct: null, live: 1, robots: [r.id] }); }
    return { review, running: running.sort((a, b) => b.live - a.live), ready };
  }

  /* ---------- the six domains, with what is in them ---------- */
  function domains(world, crew = robots(world), sorted = triage(world, crew)) {
    const projects = world.projects || world.shared?.projects || [], order = { working: 0, review: 1, queued: 2 };
    return DOMAINS.map(d => {
      const inIt = currentFirst(projects.filter(p => domainOf(p) === d.id)), has = new Set(inIt.map(p => p.id));
      const team = crew.filter(r => r.home.includes(d.id) || r.projects.some(p => has.has(p.id)));
      const tasks = crew.flatMap(r => r.tasks.filter(t => t.status !== 'done' && (has.has(t.project) || (!projects.some(p => p.id === t.project) && r.home[0] === d.id)))).sort((a, b) => order[a.status] - order[b.status]);
      // Working without a task in a queue counts where that work is.
      const live = tasks.filter(t => t.status === 'working').length + team.filter(r => r.state === 'working' && !r.live.length && (r.project ? has.has(r.project.id) : r.home[0] === d.id)).length;
      const review = sorted.review.filter(x => x.domain === d.id).length, waiting = world.waiting?.[d.id] || 0;
      return { ...d, projects: inIt, robots: team, tasks, live, review, waiting, badge: live ? 'LIVE' : review || waiting || tasks.length || inIt.some(p => p.status !== 'Active' && current(p) && !Board.completed(p)) ? 'ON CALL' : 'STANDBY' };
    });
  }

  /* ---------- the AI City ----------
     Besides the three headquarters there are four places where the work itself is done. A project belongs to one of them. */
  const PLACES = [
    ...OFFICES.map(o => ({ id: o.id + '-hq', office: o.id, name: o.name, label: o.label, color: o.color })),
    { id: 'game-studio', name: 'Game Studio', label: 'GAME STUDIO', color: '#ff6fb5' },
    { id: 'content-studio', name: 'Content Studio', label: 'CONTENT STUDIO', color: '#ffd23d' },
    { id: 'real-estate-hub', name: 'Real Estate Hub', label: 'REAL ESTATE HUB', color: '#ff5d73' },
    { id: 'code-lab', name: 'Code Lab', label: 'CODE LAB', color: '#9d7bff' },
  ];
  const SOFTWARE = /\b(apps?|software|websites?|code|dashboard|tools?|plugins?|api)\b/i;
  function placeOf(p) {
    const d = domainOf(p);
    return d === 'game-forge' ? 'game-studio' : d === 'real-estate' ? 'real-estate-hub' : d === 'content-studio' && !SOFTWARE.test(p.name) ? 'content-studio' : 'code-lab';
  }
  const WORKPLACE = { 'real-estate-leads': 'real-estate-hub', 'sermon-builder': 'content-studio' };      // where somebody works whose work names no project
  // Who walks around in the city, and where the board sends them. An AI with several jobs running is there once for each of them (twin: 1, 2, ...).
  // An errand is { place, kind, text, project }. kind: 'live' runs right now, 'next' waits in the queue and says so.
  const TWINS = 3;
  function city(crew, projects = []) {
    const find = id => projects.find(p => p.id === id), home = r => r.office + '-hq', shop = r => WORKPLACE[r.id] || (r.home[0] === 'content-studio' ? 'content-studio' : 'code-lab');
    const errand = (r, t, kind) => { const p = find(t.project); return { place: p ? placeOf(p) : shop(r), kind, text: t.title, project: p?.id || '', name: p?.name || '' }; };
    const walkers = crew.flatMap(r => {
      const live = r.live.map(t => errand(r, t, 'live')), next = r.next.map(t => errand(r, t, 'next'));
      if (r.state === 'working' && !live.length) {      // it says what it does itself, or one of its projects is under way
        const own = r.project ? [find(r.project.id)] : [], under = [...own, ...r.projects.filter(p => !own.some(o => o?.id === p.id) && ['In Progress', 'Automated'].includes(p.status) && current(p) && !Board.completed(p))].filter(Boolean);
        for (const p of under) live.push({ place: placeOf(p), kind: 'live', text: p === own[0] && r.doing ? r.doing : p.next || p.name, project: p.id, name: p.name });
        if (!live.length) live.push({ place: shop(r), kind: 'live', text: r.doing || 'Working', project: '', name: '' });
      }
      const n = r.live.length > 1 ? Math.min(TWINS, r.live.length) : 1, company = OFFICES.find(o => o.id === r.office);
      return Array.from({ length: n }, (_, i) => ({
        key: i ? r.id + '+' + i : r.id, id: r.id, twin: i, name: r.name, short: r.short, office: r.office, hq: home(r), color: company.color, accent: r.color, state: r.state, beacon: r.beacon && !i,
        errands: r.state === 'review' ? [] : [...(n > 1 ? live.filter((_, k) => k % n === i) : live), ...(i ? [] : next)], asks: !i && r.review[0]?.text || '',
      }));
    });
    const places = PLACES.map(p => {
      const team = p.office ? crew.filter(r => r.office === p.office) : crew.filter(r => walkers.some(w => w.id === r.id && w.errands.some(e => e.place === p.id && e.kind === 'live')));
      const work = p.office ? [] : currentFirst(projects.filter(x => placeOf(x) === p.id)), jobs = walkers.flatMap(w => w.errands.filter(e => e.place === p.id).map(e => ({ ...e, robot: w.id })));
      const busy = p.office ? team.filter(r => r.state === 'working').length : jobs.filter(e => e.kind === 'live').length, asks = p.office ? team.filter(r => r.beacon).length : 0, open = work.filter(x => current(x) && !Board.completed(x)).length;
      const line = p.office ? offices(crew).find(o => o.id === p.office)?.line || 'nobody here yet' : busy ? busy + (busy === 1 ? ' job' : ' jobs') + ' running' : open ? open + (open === 1 ? ' project' : ' projects') : work.length ? 'quiet these days' : 'nothing here yet';
      return { ...p, robots: team, projects: work, jobs, busy, asks, line };
    });
    return { places, walkers };
  }

  /* ---------- the plan ----------
     What there is to do, most urgent first: `max` of it at most, and the projects page asks for all of it. list: 'current', 'all' or 'completed', as on the projects page.
     tone: what colour it has. 'review' waits for Timothy, 'running' goes on right now, 'ready' only has to go out, 'calm' can wait, 'done' is done. */
  function priorities(world, crew = robots(world), list = 'current', max = 5, sorted = triage(world, crew)) {
    const projects = world.projects || world.shared?.projects || [], find = id => projects.find(p => p.id === id), done = p => !!p && Board.completed(p);
    const plain = p => ({ kind: 'project', id: p.id, title: p.name, why: done(p) ? 'Completed' : p.next || (p.blocker ? 'Held up: ' + p.blocker : p.notes || 'No next step set'), domain: domainOf(p), pct: Board.progress(p).pct, live: 0, robots: crew.filter(r => r.projects.includes(p)).map(r => r.id) });
    const dress = (x, tone) => {
      const p = x.kind === 'project' ? find(x.id) : null; if (done(p) && tone !== 'review') tone = 'done';
      const word = tone === 'done' ? 'Completed' : tone === 'review' ? (p?.clash?.length ? 'Pick one' : p?.status === 'Blocked' ? 'Blocked' : 'Needs you') : tone === 'ready' ? 'Ready to ship' : tone === 'running' ? (x.live ? 'Running' : p?.status === 'Automated' ? 'Automated' : 'In progress') : p?.status || 'Queued';
      return { ...x, tone, word };
    };
    const inList = projects.filter(Board.VIEWS[list] || current);
    let items;
    if (list === 'completed') items = inList.map(p => dress(plain(p), 'done'));
    else {
      items = [...sorted.review.map(x => dress(x, 'review')), ...sorted.running.map(x => dress(x, 'running')), ...sorted.ready.map(x => dress(x, 'ready'))];
      const has = new Set(items.filter(x => x.kind === 'project').map(x => x.id)), order = ['In Progress', 'Automated', 'Active', 'Queued'], rank = p => { const i = order.indexOf(p.status); return i < 0 ? order.length : i; };
      items.push(...inList.filter(p => !has.has(p.id)).sort((a, b) => current(b) - current(a) || rank(a) - rank(b)).map(p => dress(plain(p), 'calm')));
      items = [...items.filter(x => x.tone !== 'done'), ...items.filter(x => x.tone === 'done')];
    }
    const counts = Object.fromEntries(Object.entries(Board.VIEWS).map(([k, f]) => [k, projects.filter(f).length]));
    return { items: items.slice(0, max), more: Math.max(0, items.length - max), counts };
  }

  // What it says where there are projects, but none that is current.
  const QUIET = `Nothing in the last ${Board.CURRENT_DAYS} days`;

  /* ---------- the SYSTEMS panel ----------
     LIVE: at work right now. ON CALL: ready, and waiting for you. STANDBY: nothing to do, or not possible on this device.
     facts: { crew, domains, board: { from, problem }, wake: 'on' | 'off' | 'no', speech: 'yes' | 'typing' | 'no',
     voice: 'british' | 'other' | 'muted' | 'no', office: true if the 3D city can be shown, offline: 'saved' | 'desktop' | 'no' } */
  function systems({ crew = [], domains = [], board = {}, wake = 'no', speech = 'no', voice = 'no', office = true, offline = 'no' }) {
    const claude = crew.find(r => r.id === 'claude'), busy = crew.filter(r => r.state === 'working').length, area = id => domains.find(d => d.id === id);
    const pick = (value, answers) => answers[value] || answers.no;
    const some = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
    const work = (id, name) => { const d = area(id), n = d?.projects.filter(current).length; return { id, name, badge: d?.badge || 'STANDBY', note: !d ? '' : d.live ? some(d.live, 'job') + ' running now' : d.tasks.length ? some(d.tasks.length, 'task') + ' waiting' : n ? some(n, 'project') : d.projects.length ? QUIET : 'Nothing posted yet', go: { type: 'domain', id } }; };
    return [
      { id: 'wake-word', name: 'wake word', ...pick(wake, { on: { badge: 'LIVE', note: 'Listening for \u201cJarvis\u201d' }, off: { badge: 'ON CALL', note: 'Off. Turn it on in the voice settings' }, no: { badge: 'STANDBY', note: 'This device doesn\u2019t let a page listen all the time' } }), go: { type: 'settings' } },
      { id: 'speech-in', name: 'speech in', ...pick(speech, { yes: { badge: 'LIVE', note: 'The microphone works here' }, recorder: { badge: 'ON CALL', note: 'Records you, then your AI key writes it out' }, typing: { badge: 'ON CALL', note: 'Use the microphone key on your keyboard' }, no: { badge: 'STANDBY', note: 'No microphone here, so type instead' } }), go: { type: 'settings' } },
      { id: 'jarvis-voice', name: 'jarvis voice', ...pick(voice, { british: { badge: 'LIVE', note: 'British male voice' }, other: { badge: 'ON CALL', note: 'No British male voice on this device, so the closest one' }, muted: { badge: 'STANDBY', note: 'Muted' }, no: { badge: 'STANDBY', note: 'This device can\u2019t speak' } }), go: { type: 'settings' } },
      { id: 'claude-max', name: 'claude max', badge: claude?.state === 'working' ? 'LIVE' : claude?.next.length || claude?.beacon ? 'ON CALL' : 'STANDBY', note: claude ? claude.live.length ? some(claude.live.length, 'job') + ' running now' : claude.line : '', go: { type: 'robot', id: 'claude' } },
      work('game-forge', 'game forge'),
      { id: 'projects-board', name: 'projects board', badge: board.from === 'GitHub' && !board.problem ? 'LIVE' : board.from ? 'ON CALL' : 'STANDBY', note: board.from === 'GitHub' && !board.problem ? 'Read from GitHub' : board.from ? 'Showing the last saved copy' : 'Not loaded yet', go: { type: 'page', id: 'projects' } },
      work('real-estate', 'real estate'),
      work('trading-desk', 'trading desk'),
      { id: 'ai-city', name: 'ai city', badge: !office ? 'STANDBY' : busy ? 'LIVE' : 'ON CALL', note: office ? `${busy} of ${crew.length} working` : 'This device can\u2019t show 3D, so it is a list', go: { type: 'page', id: 'office' } },
      { id: 'offline-cache', name: 'offline cache', ...pick(offline, { saved: { badge: 'LIVE', note: 'Opens without internet' }, desktop: { badge: 'LIVE', note: 'Runs from this computer' }, no: { badge: 'STANDBY', note: 'Not saved for offline use yet' } }), go: { type: 'about' } },
    ];
  }

  // What to tell an AI so that its robot shows what it is really doing.
  function howToPost(r) {
    const example = { id: r.id, name: r.name, runsOn: r.runsOn, office: r.office, role: r.role, status: 'working', now: 'What you are doing, in one line', review: '', updated: Board.today() };
    return `You are ${r.name}, one of Timothy's AI assistants. His Command Center shows each of you as a robot walking around a small city, and it reads what you are doing from projects.json on the main branch of Timothy192001/command-center.

Whenever you start something, finish it, or need Timothy, update your own entry in the "agents" list there:

${JSON.stringify(example, null, 2)}

- status: "working", "review" (you are waiting for Timothy) or "standby".
- now: what you are doing, in one short line.
- review: what you need from Timothy. Leave it empty when you need nothing.
- updated: today's date.

To list your tasks too, keep them under "queues" as "${r.id}": [{ "id": "short-name", "title": "...", "prompt": "...", "status": "queued" }]. A task is queued, working, review or done.

Change nothing else in the file, and commit it to main. If you cannot write to GitHub, give Timothy your entry so he can paste it in.

The repository is public. Never put names of clients or leads, addresses, phone numbers, account numbers, balances, positions, passwords or keys in it.`;
  }

  const Crew = { DOMAINS, ROBOTS, OFFICES, PLACES, QUIET, offices, city, placeOf, priorities, domainOf, robotOf, projects: projectsOf, robots, triage, domains, systems, howToPost, shippable };
  if (typeof module === 'object' && module.exports) module.exports = Crew; else root.Crew = Crew;
})(globalThis);
