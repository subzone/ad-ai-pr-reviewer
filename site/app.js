(() => {
  const $ = (id) => document.getElementById(id);
  const state = {
    dest: 'anthropic', git: 'azure-repos', action: 'reviewPR', ai: 'anthropic',
    mode: 'per-file', cmode: 'per-file', model: 'claude-sonnet-4-6',
  };

  // Buttons that hold one choice per group
  document.addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    const { set, val } = chip.dataset;
    state[set] = val;
    document.querySelectorAll(`.chip[data-set="${set}"]`).forEach((c) =>
      c.setAttribute('aria-pressed', String(c === chip)));
    if (set === 'dest') renderDest();
    else if (set === 'cmode') renderCost();
    else { if (set === 'ai') renderModels(); renderBuilder(); }
  });

  // ── Example review comment ────────────────────────────────────────────────
  const line = $('line').querySelector('.t');
  const original = line.textContent;
  $('commit').addEventListener('click', () => {
    const committed = $('committed').textContent !== '';
    line.textContent = committed ? original
      : '    cursor.execute("SELECT * FROM refunds WHERE id = %s", (refund_id,))';
    $('committed').textContent = committed ? '' : ' Committed. The line above is fixed.';
    $('commit').textContent = committed ? 'Commit suggestion' : 'Undo';
  });

  // ── Data path ─────────────────────────────────────────────────────────────
  const DEST = {
    anthropic: ['Your Anthropic account', 'Claude API', 'Under your agreement with Anthropic'],
    bedrock: ['Your AWS account', 'Amazon Bedrock', 'Your region, IAM and logging'],
    vertex: ['Your Google Cloud project', 'Vertex AI', 'Your region, IAM and logging'],
    azure: ['Your Azure subscription', 'Azure AI Foundry', 'Your own deployment'],
    'azure-openai': ['Your Azure subscription', 'Azure OpenAI', 'Your own deployment'],
    litellm: ['Your network', 'LiteLLM proxy', 'Sends it to the models you configured'],
  };
  function renderDest() {
    const [head, name, note] = DEST[state.dest];
    $('desthead').textContent = head;
    $('destname').textContent = name;
    $('destnote').textContent = note;
  }

  // ── Pipeline builder ──────────────────────────────────────────────────────
  const MODELS = {
    anthropic: [['claude-sonnet-4-6', 'Sonnet, balanced'], ['claude-haiku-4-5-20251001', 'Haiku, cheapest'], ['claude-opus-4-6', 'Opus, most thorough']],
    vertex: [['claude-sonnet-4-6', 'Sonnet, balanced'], ['claude-opus-4-6', 'Opus, most thorough']],
    bedrock: [['global.anthropic.claude-sonnet-4-6', 'Sonnet, balanced'], ['global.anthropic.claude-haiku-4-5-20251001-v1:0', 'Haiku, cheapest'], ['global.anthropic.claude-opus-4-6-v1', 'Opus, most thorough']],
  };
  const MODEL_HINT = {
    azure: 'Your Claude deployment name', 'azure-openai': 'Your deployment name',
    litellm: 'The model name your proxy uses', googleai: 'A Gemini model ID', githubmodels: 'A GitHub Models ID',
  };
  const AI = {
    anthropic: { secrets: ['ANTHROPIC_API_KEY'], yaml: ['aiApiKey: $(ANTHROPIC_API_KEY)'] },
    azure: { secrets: ['AZURE_AI_API_KEY', 'AZURE_AI_ENDPOINT'], yaml: ['aiApiKey: $(AZURE_AI_API_KEY)', 'aiBaseUrl: $(AZURE_AI_ENDPOINT)'] },
    'azure-openai': { secrets: ['AZURE_OPENAI_API_KEY', 'AZURE_OPENAI_ENDPOINT'], yaml: ['aiApiKey: $(AZURE_OPENAI_API_KEY)', 'aiBaseUrl: $(AZURE_OPENAI_ENDPOINT)'] },
    bedrock: { secrets: ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY'], yaml: ['awsRegion: us-east-1', 'awsAccessKeyId: $(AWS_ACCESS_KEY_ID)   # remove both keys if the agent has an IAM role', 'awsSecretAccessKey: $(AWS_SECRET_ACCESS_KEY)'] },
    vertex: { secrets: ['GCP_PROJECT_ID'], yaml: ['gcpProjectId: $(GCP_PROJECT_ID)', 'gcpRegion: us-east5'] },
    litellm: { secrets: ['LITELLM_API_KEY', 'LITELLM_BASE_URL'], yaml: ['aiApiKey: $(LITELLM_API_KEY)', 'aiBaseUrl: $(LITELLM_BASE_URL)'] },
    googleai: { secrets: ['GOOGLE_AI_API_KEY'], yaml: ['aiApiKey: $(GOOGLE_AI_API_KEY)'] },
    githubmodels: { secrets: ['GITHUB_MODELS_TOKEN'], yaml: ['aiApiKey: $(GITHUB_MODELS_TOKEN)'] },
  };
  const GIT = {
    'azure-repos': { secrets: [] },
    github: { secrets: ['GITHUB_PAT'], token: '$(GITHUB_PAT)', repo: 'myorg/myrepo' },
    gitlab: { secrets: ['GITLAB_PAT'], token: '$(GITLAB_PAT)', repo: 'mygroup/myproject' },
    bitbucket: { secrets: ['BITBUCKET_USERNAME', 'BITBUCKET_APP_PASSWORD'], token: '$(BITBUCKET_USERNAME):$(BITBUCKET_APP_PASSWORD)', repo: 'myworkspace/myrepo' },
    'bitbucket-server': { secrets: ['BITBUCKET_PAT'], token: '$(BITBUCKET_PAT)', repo: 'PROJECT/myrepo' },
  };
  // Azure Pipelines cannot start YAML pull request builds for these hosts.
  const MANUAL = ['gitlab', 'bitbucket-server'];

  function renderModels() {
    const list = MODELS[state.ai];
    $('models').innerHTML = '';
    $('models').hidden = !list;
    $('modeltext').hidden = !!list;
    if (list) {
      state.model = list[0][0];
      for (const [id, label] of list) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'chip'; b.textContent = label;
        b.dataset.set = 'model'; b.dataset.val = id;
        b.setAttribute('aria-pressed', String(id === state.model));
        $('models').append(b);
      }
    } else {
      state.model = '';
      $('modeltext').value = '';
      $('modeltext').placeholder = MODEL_HINT[state.ai];
    }
  }

  const usesAi = () => state.action !== 'commentPR';
  const secrets = () => [...GIT[state.git].secrets, ...(usesAi() ? AI[state.ai].secrets : [])];

  function yaml() {
    const { git, action, ai, mode } = state;
    const g = GIT[git];
    const manual = MANUAL.includes(git) && action !== 'createPR';
    const out = [];
    if (action === 'createPR') out.push('trigger:', '  branches:', '    include: [feature/*]');
    else {
      out.push('trigger: none');
      if (manual) out.push('', 'parameters:', '- name: prNumber', '  type: number');
      else if (git !== 'azure-repos') out.push('', 'pr:', '  branches:', '    include: [main]');
    }
    const names = secrets();
    if (names.length) out.push('', 'variables:', `- group: ai-reviewer-secrets   # ${names.join(', ')}`);
    out.push('', 'pool:', '  vmImage: ubuntu-latest', '', 'steps:', '- task: AiPrReviewer@1', '  inputs:');
    const put = (s) => out.push(`    ${s}`);
    put(`action: ${action}`);
    put(`provider: ${git}`);
    if (g.token) {
      put(`accessToken: ${g.token}`);
      put(`repository: ${g.repo}   # change this`);
    }
    if (git === 'bitbucket-server') put('serverUrl: https://bitbucket.example.com   # change this');
    if (git === 'gitlab' && $('self').checked) put('serverUrl: https://gitlab.example.com   # change this');
    if (action === 'createPR') { put('sourceBranch: $(Build.SourceBranch)'); put('targetBranch: main'); }
    else if (manual) put('prNumber: ${{ parameters.prNumber }}');
    else if (git !== 'azure-repos') put('prNumber: $(System.PullRequest.PullRequestNumber)');
    if (action === 'commentPR') { put('commentBody: |'); put('  Build $(Build.BuildNumber) finished.'); }
    if (usesAi()) {
      put('enableAiReview: true');
      if (ai !== 'anthropic') put(`aiProvider: ${ai}`);
      AI[ai].yaml.forEach(put);
      put(`aiModel: ${quote(state.model || 'CHANGE-ME')}`);
      if (mode !== 'standard') put('aiReviewMode: per-file');
      if (mode === 'skills') {
        put('aiEnableSkills: true');
        put('aiSkills: security,performance');
        put('aiSkillAutoDetect: true   # adds database, API or accessibility when relevant');
      }
      const ctx = $('ctx').value.trim();
      if (ctx) put(`aiReviewContext: ${JSON.stringify(ctx)}`);
    }
    return out.join('\n');
  }
  const quote = (s) => (/^[\w./:-]+$/.test(s) ? s : JSON.stringify(s));

  function nextSteps() {
    const { git, action } = state;
    const steps = ['Install the extension in your Azure DevOps organization.'];
    const names = secrets();
    if (names.length) steps.push(`In <b>Pipelines, Library</b>, create a variable group named <code>ai-reviewer-secrets</code> with ${names.map((n) => `<code>${n}</code>`).join(', ')}. Mark keys and tokens as secret.`);
    if (state.ai === 'vertex' && usesAi()) steps.push('Give the pipeline a service account key file and set <code>GOOGLE_APPLICATION_CREDENTIALS</code> to its path.');
    steps.push(MANUAL.includes(git)
      ? 'Commit this file to a repository that Azure Pipelines can build, such as Azure Repos, and create a pipeline from it.'
      : 'Commit this file to your repository and create a pipeline from it.');
    if (git === 'azure-repos') {
      steps.push('In <b>Project settings, Repositories, your repository, Security</b>, set <b>Contribute to pull requests</b> to Allow for the project’s Build Service.');
      if (action !== 'createPR') steps.push('In <b>Policies</b> for your target branch, add the pipeline under <b>Build validation</b>. Choose Optional to start.');
    } else if (MANUAL.includes(git) && action !== 'createPR') {
      steps.push('Azure Pipelines cannot start this from a pull request on this git host. Run it with the pull request number, by hand or through the <a href="https://learn.microsoft.com/rest/api/azure/devops/pipelines/runs/run-pipeline">Runs API</a>.');
    }
    if (git === 'bitbucket' && action !== 'createPR') steps.push('Check the first run’s log. If the pull request number is empty, pass it as a pipeline parameter instead.');
    steps.push(action === 'createPR' ? 'Push a branch named <code>feature/…</code> to try it.' : MANUAL.includes(git) ? 'Check the comments on the pull request.' : 'Open a pull request to try it.');
    return steps;
  }

  function highlight(text) {
    const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return esc.split('\n').map((l) => l
      .replace(/( {3}#.*)$/, '<span class="c">$1</span>')
      .replace(/^(\s*(?:- )?)([A-Za-z]+)(:)/, '$1<span class="k">$2</span>$3')
      .replace(/(\$\([\w.]+\)|\$\{\{.*?\}\})/g, '<span class="v">$1</span>')).join('\n');
  }

  function renderBuilder() {
    $('selfhost').hidden = state.git !== 'gitlab';
    $('aiopts').hidden = !usesAi();
    $('yaml').innerHTML = highlight(yaml());
    $('next').innerHTML = nextSteps().map((s) => `<li>${s}</li>`).join('');
  }
  $('ctx').addEventListener('input', renderBuilder);
  $('self').addEventListener('change', renderBuilder);
  $('modeltext').addEventListener('input', (e) => { state.model = e.target.value.trim(); renderBuilder(); });
  $('copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(yaml()); $('copy').textContent = 'Copied'; }
    catch { getSelection().selectAllChildren($('yaml')); $('copy').textContent = 'Press Ctrl+C'; }
    setTimeout(() => { $('copy').textContent = 'Copy'; }, 2000);
  });

  // ── Cost estimate ─────────────────────────────────────────────────────────
  // Fixed prompt text was measured from the extension: about 1,700 characters in
  // standard mode, 2,750 per file, 2,300 per specialist and 1,300 for the summary.
  const PRICES = [['Haiku 4.5', 1, 5], ['Sonnet 4.6', 3, 15], ['Opus 4.6', 5, 25]];
  const CHARS = 4, LINE = 12, OUT = 400;
  function tokens(files, lines, mode) {
    if (mode === 'standard') return { input: 1700 / CHARS + Math.min(lines, 500) * LINE, output: OUT * 2, calls: 1 };
    const perFile = Math.min(lines / files, 166) * LINE;
    const readers = mode === 'skills' ? 2 : 1;
    const n = files * readers;
    return {
      input: n * ((mode === 'skills' ? 2300 : 2750) / CHARS + perFile) + 1300 / CHARS + n * OUT,
      output: n * OUT + OUT, calls: n + 1,
    };
  }
  const money = (n) => (n < 100 && !Number.isInteger(n) ? `$${n.toFixed(2)}` : `$${Math.round(n).toLocaleString('en-US')}`);
  function renderCost() {
    const v = (id) => Number($(id).value);
    for (const id of ['prs', 'files', 'lines', 'devs']) $(`${id}-o`).textContent = v(id).toLocaleString('en-US');
    $('seat-o').textContent = `$${v('seat')} each`;
    const t = tokens(v('files'), v('lines'), state.cmode);
    const rows = PRICES.map(([name, i, o]) => {
      const each = (t.input * i + t.output * o) / 1e6;
      return { name, each, month: each * v('prs') };
    });
    const seat = v('devs') * v('seat');
    const max = Math.max(seat, ...rows.map((r) => r.month));
    const bar = (name, value, cls, tip) =>
      `<span class="name">${name}</span><div class="track" title="${tip}"><div class="bar ${cls}" style="width:${(value / max) * 78}%"></div><b>${money(value)}</b></div>`;
    $('bars').innerHTML = rows.map((r) => bar(r.name, r.month, '', `${money(r.each)} per review, ${t.calls} AI ${t.calls === 1 ? 'call' : 'calls'}`)).join('')
      + bar('Per-seat tool', seat, 'seat', `${v('devs')} developers at $${v('seat')}`);
    $('costhead').textContent = `About ${money(rows[1].month)} a month with Sonnet, for ${v('prs').toLocaleString('en-US')} reviews`;
    $('costtable').innerHTML = rows.map((r) => `<tr><td>${r.name}</td><td class="num">${Math.round(t.input).toLocaleString('en-US')}</td><td class="num">${t.output.toLocaleString('en-US')}</td><td class="num">$${r.each.toFixed(3)}</td><td class="num">${money(r.month)}</td></tr>`).join('')
      + `<tr><td>Per-seat tool</td><td class="num"></td><td class="num"></td><td class="num"></td><td class="num">${money(seat)}</td></tr>`;
  }
  ['prs', 'files', 'lines', 'devs', 'seat'].forEach((id) => $(id).addEventListener('input', renderCost));

  renderDest(); renderModels(); renderBuilder(); renderCost();
  fetch('vss-extension.json').then((r) => r.json()).then((d) => { $('version').textContent = d.version; }).catch(() => {});
})();
