// ====== SETTINGS ======
// Paste the Web app URL you get after deploying Code.gs (ends in /exec)
const ENDPOINT = 'https://script.google.com/macros/s/AKfycbxQPzFOyhjzgUMgQV4zhoCUs4bigvuzYgnv6TnTr41Uiud_sG7lOgXGFJaWArVAX7M50Q/exec';
const MAX_TOTAL_MB = 35;
const MAX_TOTAL_BYTES = MAX_TOTAL_MB * 1024 * 1024;
// ======================

const $ = (id) => document.getElementById(id);
const form = $('report-form');
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const IGNORED = /^(\.DS_Store|Thumbs\.db|desktop\.ini)$/i;

// Everything the person has picked: [{ file, path, key }]
let selected = [];

// ---------- set up period inputs ----------
MONTHS.forEach((m, i) => {
  const opt = document.createElement('option');
  opt.value = String(i + 1).padStart(2, '0');
  opt.textContent = m;
  $('month').appendChild(opt);
});

const today = new Date();
$('year').value = today.getFullYear();
$('month').value = String(today.getMonth() + 1).padStart(2, '0');
$('week-ending').value = upcomingFriday(today);

function upcomingFriday(d) {
  const x = new Date(d);
  x.setDate(x.getDate() + ((5 - x.getDay() + 7) % 7));
  return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
}

// ---------- current values ----------
function reportType() {
  return form.elements.type.value; // 'weekly' | 'monthly' | 'documents'
}

function periodLabel() {
  const type = reportType();
  if (type === 'weekly') {
    return $('week-ending').value ? 'Week ending ' + $('week-ending').value : '';
  }
  if (type === 'monthly') {
    const m = $('month').value;
    return $('year').value ? $('year').value + '-' + m + ' ' + MONTHS[Number(m) - 1] : '';
  }
  // documents: use today's date as a filing date
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// ---------- live "will be saved to" preview ----------
function updatePreview() {
  const type = reportType();
  document.body.dataset.type = type;

  $('period-weekly').hidden  = type !== 'weekly';
  $('period-monthly').hidden = type !== 'monthly';

  const who = $('name').value.trim() || 'Your name';
  const folder = type === 'monthly' ? 'Monthly' : type === 'weekly' ? 'Weekly' : 'Documents';
  $('path-preview').textContent =
    who + ' / ' + folder + ' / ' + (periodLabel() || 'Choose a period');
}

form.addEventListener('input', updatePreview);
form.addEventListener('change', updatePreview);

// ---------- remember name and email on this device ----------
try {
  $('name').value = localStorage.getItem('rp_name') || '';
  $('email').value = localStorage.getItem('rp_email') || '';
} catch (e) {}
updatePreview();

// ---------- files and folders ----------
function totalBytes() {
  return selected.reduce((n, s) => n + s.file.size, 0);
}

function fmtSize(b) {
  return b < 1024 * 1024 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1024 / 1024).toFixed(1) + ' MB';
}

function addItem(file, path) {
  if (IGNORED.test(file.name)) return;
  const key = path + '|' + file.size;
  if (!selected.some((s) => s.key === key)) selected.push({ file, path, key });
}

function addFiles(fileList, fromFolder) {
  Array.from(fileList).forEach((f) =>
    addItem(f, fromFolder && f.webkitRelativePath ? f.webkitRelativePath : f.name));
  renderList();
}

function renderList() {
  const list = $('file-list');
  list.innerHTML = '';
  selected.forEach((s, i) => {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'fi-name';
    name.textContent = s.path;
    name.title = s.path;
    const size = document.createElement('span');
    size.className = 'fi-size';
    size.textContent = fmtSize(s.file.size);
    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'fi-remove';
    rm.setAttribute('aria-label', 'Remove ' + s.path);
    rm.textContent = '\u00d7';
    rm.addEventListener('click', () => { selected.splice(i, 1); renderList(); });
    li.append(name, size, rm);
    list.appendChild(li);
  });

  const total = totalBytes();
  const over = total > MAX_TOTAL_BYTES;
  $('dz-summary').hidden = !selected.length;
  $('dz-count').textContent = selected.length + (selected.length === 1 ? ' file' : ' files') +
    ' \u00b7 ' + fmtSize(total) + ' of ' + MAX_TOTAL_MB + ' MB';
  $('dz-meter').classList.toggle('over', over);
  $('dz-meter-fill').style.width = Math.min(100, (total / MAX_TOTAL_BYTES) * 100) + '%';

  if (over) {
    showError('Selection is ' + fmtSize(total) + '. The limit is ' + MAX_TOTAL_MB +
      ' MB in total. Remove some files or compress them.');
  } else {
    hideError();
  }
}

// Pickers
$('pick-files').addEventListener('click', () => $('files').click());
$('pick-folder').addEventListener('click', () => $('folder').click());
$('files').addEventListener('change', () => { addFiles($('files').files, false); $('files').value = ''; });
$('folder').addEventListener('change', () => { addFiles($('folder').files, true); $('folder').value = ''; });
$('clear-files').addEventListener('click', () => { selected = []; renderList(); });

// Drag & drop (files and whole folders)
function readEntry(entry, prefix) {
  return new Promise((resolve) => {
    if (entry.isFile) {
      entry.file((f) => { addItem(f, prefix + f.name); resolve(); }, resolve);
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      const found = [];
      const next = () => reader.readEntries(async (batch) => {
        if (!batch.length) {
          await Promise.all(found.map((e) => readEntry(e, prefix + entry.name + '/')));
          return resolve();
        }
        found.push(...batch);
        next(); // readEntries returns results in chunks
      }, resolve);
      next();
    } else {
      resolve();
    }
  });
}

const dz = $('dropzone');
['dragenter', 'dragover'].forEach((t) => dz.addEventListener(t, (e) => {
  e.preventDefault();
  dz.classList.add('is-over');
}));
dz.addEventListener('dragleave', (e) => {
  if (!dz.contains(e.relatedTarget)) dz.classList.remove('is-over');
});
dz.addEventListener('drop', async (e) => {
  e.preventDefault();
  dz.classList.remove('is-over');
  const items = e.dataTransfer.items;
  if (items && items.length && items[0].webkitGetAsEntry) {
    // Grab entries before any await, the browser clears them afterwards
    const entries = Array.from(items).map((i) => i.webkitGetAsEntry()).filter(Boolean);
    await Promise.all(entries.map((en) => readEntry(en, '')));
    renderList();
  } else {
    addFiles(e.dataTransfer.files, false);
  }
});
// Stop the browser opening a file that is dropped outside the box
['dragover', 'drop'].forEach((t) => window.addEventListener(t, (e) => e.preventDefault()));

function readFile(item) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve({
      name: item.file.name,
      path: item.path,            // "Folder/Sub/file.pdf", or just the file name for loose files
      mime: item.file.type,
      data: String(r.result).split(',')[1]
    });
    r.onerror = () => reject(new Error('Could not read ' + item.path + '.'));
    r.readAsDataURL(item.file);
  });
}

// ---------- errors ----------
function showError(msg) { $('error').textContent = msg; $('error').hidden = false; }
function hideError() { $('error').hidden = true; }

// ---------- submit ----------
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  hideError();

  const name = $('name').value.trim();
  const email = $('email').value.trim();
  const period = periodLabel();
  const code = $('code').value;

  if (!name) return showError('Enter your full name.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return showError('Enter a valid work email.');
  if (!period) return showError('Choose the period this report covers.');
  if (!selected.length) return showError('Attach a file or a folder.');
  if (!code) return showError('Enter the access code.');
  if (totalBytes() > MAX_TOTAL_BYTES) return showError('Files are over ' + MAX_TOTAL_MB + ' MB in total.');
  if (!ENDPOINT || ENDPOINT.startsWith('PASTE_')) return showError('This page is not connected yet. Add the Web app URL at the top of script.js.');

  const btn = $('submit');
  btn.disabled = true;
  btn.textContent = 'Sending…';

  try {
    const payload = {
      type: reportType(),
      name, email, period, code,
      files: await Promise.all(selected.map(readFile))
    };

    const result = await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', ENDPOINT, true);
      xhr.setRequestHeader('Content-Type', 'text/plain;charset=utf-8');

      xhr.onload = () => {
        let parsed;
        try { parsed = JSON.parse(xhr.responseText); }
        catch (err) { return reject(new Error('Unexpected response from the server.')); }
        if (xhr.status < 200 || xhr.status >= 300) {
          return reject(new Error(parsed.error || 'The report could not be saved.'));
        }
        resolve(parsed);
      };
      xhr.onerror = () => reject(new Error('Network error. Check your connection and try again.'));
      xhr.ontimeout = () => reject(new Error('The upload timed out. Try a smaller file or a better connection.'));

      xhr.send(JSON.stringify(payload));
    });

    if (!result.ok) throw new Error(result.error || 'The report could not be saved.');

    try { localStorage.setItem('rp_name', name); localStorage.setItem('rp_email', email); } catch (err) {}
    // Show the success screen. Never let a missing element turn a saved upload into an error.
    const donePath = $('done-path');
    if (donePath) donePath.textContent = result.path + ' / ' + period;
    const doneBox = $('done');
    if (doneBox) {
      form.hidden = true;
      doneBox.hidden = false;
    } else {
      showError('Saved to Google Drive: ' + result.path + ' / ' + period);
    }
  } catch (err) {
    showError(err.message || 'Something went wrong. Check your connection and try again.');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Send file(s)';
  }
});

// ---------- start over ----------
$('again').addEventListener('click', () => {
  $('code').value = '';
  selected = [];
  renderList();
  $('done').hidden = true;
  form.hidden = false;
  updatePreview();
});