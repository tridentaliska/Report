// ====== SETTINGS ======
// Paste the Web app URL you get after deploying Code.gs (ends in /exec)
const ENDPOINT = 'https://script.google.com/macros/s/AKfycbx6lcccNpLVeSWoTH7jHQrH6QY23kn6Ugduts8xO_0n_N9YcwG5MDGwitPx1jK3LfFe/exec';
const MAX_TOTAL_BYTES = 1024 * 1024 * 1024;
// ======================

const $ = (id) => document.getElementById(id);
const form = $('report-form');
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
 
// ---------- loader elements ----------
const progressEl   = $('progress');
const progressFill = $('progress-fill');
const progressText = $('progress-text');
 
function showProgress(text) {
  progressEl.hidden = false;
  progressEl.classList.add('indeterminate');
  progressFill.style.width = '';   // let the CSS class set the width
  progressText.textContent = text || 'Preparing files…';
}
function setProgress(pct, text) {
  progressEl.hidden = false;
  progressEl.classList.remove('indeterminate');
  progressFill.style.width = pct + '%';
  if (text) progressText.textContent = text;
}
function hideProgress() {
  progressEl.hidden = true;
  progressEl.classList.remove('indeterminate');
  progressFill.style.width = '0%';
}
 
// ---------- errors ----------
function showError(msg) { $('error').textContent = msg; $('error').hidden = false; }
function hideError() { $('error').hidden = true; }
 
// ---------- set up period inputs ----------
MONTHS.forEach((m, i) => {
  const opt = document.createElement('option');
  opt.value = String(i + 1).padStart(2, '0');
  opt.textContent = m;
  $('month').appendChild(opt);
});
 
function pad(n) { return String(n).padStart(2, '0'); }
 
function upcomingFriday(d) {
  const x = new Date(d);
  x.setDate(x.getDate() + ((5 - x.getDay() + 7) % 7));
  return x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate());
}
 
const today = new Date();
$('year').value = today.getFullYear();
$('month').value = pad(today.getMonth() + 1);
$('week-ending').value = upcomingFriday(today);
 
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
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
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
 
// ---------- attachments ----------
$('files').addEventListener('change', () => {
  const files = Array.from($('files').files);
  const total = files.reduce((n, f) => n + f.size, 0);
  $('file-list').innerHTML = '';
  files.forEach((f) => {
    const li = document.createElement('li');
    li.textContent = f.name + ' (' + (f.size / 1024 / 1024).toFixed(1) + ' MB)';
    $('file-list').appendChild(li);
  });
  if (total > MAX_TOTAL_BYTES) showError('Files are over 10 MB in total. Remove some or compress them.');
  else hideError();
});
 
function readFile(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve({ name: file.name, mime: file.type, data: String(r.result).split(',')[1] });
    r.onerror = () => reject(new Error('Could not read ' + file.name + '.'));
    r.readAsDataURL(file);
  });
}
 
// ---------- upload with progress ----------
function uploadReport(payload) {
  return new Promise((resolve, reject) => {
    let creep = null;
    const stopCreep = () => { if (creep) { clearInterval(creep); creep = null; } };
 
    const xhr = new XMLHttpRequest();
    xhr.open('POST', ENDPOINT, true);
    // text/plain avoids a CORS preflight, which Apps Script cannot answer
    xhr.setRequestHeader('Content-Type', 'text/plain;charset=utf-8');
 
    // Real network progress: first 90% of the bar
    xhr.upload.onprogress = (ev) => {
      if (!ev.lengthComputable) return;
      const pct = Math.round((ev.loaded / ev.total) * 100);
      setProgress(Math.min(90, pct * 0.9), 'Uploading… ' + pct + '%');
    };
 
    // Bytes are on the server. Apps Script is now writing to Drive,
    // which XHR cannot report, so creep slowly from 90% toward 99%.
    xhr.upload.onload = () => {
      let p = 90;
      setProgress(p, 'Saving to Drive…');
      stopCreep();
      creep = setInterval(() => {
        p = Math.min(99, p + 0.3);
        setProgress(p, 'Saving to Drive…');
      }, 500);
    };
 
    xhr.onload = () => {
      stopCreep();
      let parsed;
      try { parsed = JSON.parse(xhr.responseText); }
      catch (err) { return reject(new Error('Unexpected response from the server.')); }
      if (xhr.status < 200 || xhr.status >= 300) {
        return reject(new Error(parsed.error || 'The report could not be saved.'));
      }
      resolve(parsed);
    };
    xhr.onerror   = () => { stopCreep(); reject(new Error('Network error. Check your connection and try again.')); };
    xhr.ontimeout = () => { stopCreep(); reject(new Error('The upload timed out. Try a smaller file or a better connection.')); };
    xhr.onabort   = () => { stopCreep(); reject(new Error('The upload was cancelled.')); };
 
    xhr.send(JSON.stringify(payload));
  });
}
 
// ---------- submit ----------
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  hideError();
 
  const name = $('name').value.trim();
  const email = $('email').value.trim();
  const period = periodLabel();
  const code = $('code').value;
  const files = Array.from($('files').files);
 
  if (!name) return showError('Enter your full name.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return showError('Enter a valid work email.');
  if (!period) return showError('Choose the period this report covers.');
  if (!files.length) return showError('Attach your report file.');
  if (!code) return showError('Enter the access code.');
  if (files.reduce((n, f) => n + f.size, 0) > MAX_TOTAL_BYTES) return showError('Files are over 10 MB in total.');
  if (ENDPOINT.startsWith('PASTE_')) return showError('This page is not connected yet. Add the Web app URL in script.js.');
 
  const btn = $('submit');
  btn.disabled = true;
  btn.textContent = 'Sending…';
 
  try {
    // 1) Encoding phase: no bytes sent yet, so show an indeterminate bar.
    showProgress('Preparing files…');
 
    const payload = {
      type: reportType(),
      name, email, period, code,
      files: await Promise.all(files.map(readFile))
    };
 
    // 2) Upload + save phase
    setProgress(0, 'Uploading… 0%');
    const result = await uploadReport(payload);
 
    if (!result.ok) throw new Error(result.error || 'The report could not be saved.');
 
    setProgress(100, 'Done');
    try { localStorage.setItem('rp_name', name); localStorage.setItem('rp_email', email); } catch (err) {}
    $('done-path').textContent = result.path + ' / ' + period;
    form.hidden = true;
    $('done').hidden = false;
  } catch (err) {
    showError(err.message || 'Something went wrong. Check your connection and try again.');
  } finally {
    hideProgress();
    btn.disabled = false;
    btn.textContent = 'Send file(s)';
  }
});
 
// ---------- start over ----------
$('again').addEventListener('click', () => {
  $('code').value = '';
  $('files').value = '';
  $('file-list').innerHTML = '';
  hideError();
  hideProgress();
  $('done').hidden = true;
  form.hidden = false;
  updatePreview();
});
 