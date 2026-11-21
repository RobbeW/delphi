/* Importer: info.csv / gemapte CSV -> Dataset (attempts, placeholders, studenten, oefeningen, validatie). */
(function (DD) {
  'use strict';

  const STATUS_MAP = {
    'correct': 'accepted',
    'wrong': 'incorrect_result',
    'compilation error': 'syntax_or_compilation_error',
    'runtime error': 'runtime_error'
  };

  const str = (v) => (v == null ? '' : String(v).trim());
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const normName = (n) => str(n).replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
  const dirname = (p) => {
    const s = normName(p);
    const i = s.lastIndexOf('/');
    return i < 0 ? '' : s.slice(0, i);
  };
  const splitLabels = (v) => {
    const out = [];
    for (const l of String(v == null ? '' : v).split(/[,;|]/)) {
      const t = l.trim();
      if (t && !out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t);
    }
    return out;
  };

  function fromRows(rows, opts) {
    opts = opts || {};
    const memberNames = opts.memberNames || null;
    const ds = {
      sourceName: opts.sourceName || '',
      importedAt: Date.now(),
      attempts: [], placeholders: [], students: {}, exercises: {}, detectedLabels: {},
      validation: {
        archiveMembers: opts.archiveMembers || 0, pythonMembers: opts.pythonMembers || 0,
        records: rows.length, attempts: 0, placeholders: 0,
        invalidRows: [], missingFiles: [], duplicateSubmissionIds: [], conflictingSubmissionIds: [], multiPathSubmissionIds: [],
        unknownStatuses: {}, timestampsWithoutOffset: 0, firstEventMs: null, lastEventMs: null
      },
      archive: null
    };
    const v = ds.validation;
    const seen = new Map();
    const dupSet = new Set(), confSet = new Set(), missSet = new Set(), multiSet = new Set();
    const labelStudents = {};

    rows.forEach((row, i) => {
      const line = i + 2;
      const sid = str(row.id), eid = str(row.exercise_id);
      if (!sid || !eid) {
        v.invalidRows.push({ line, reason_nl: !sid ? 'Studenten-id ontbreekt.' : 'Oefening-id (exercise_id) ontbreekt.' });
        return;
      }
      const filename = str(row.filename);
      const subId = str(row.submission_id), rawStatus = str(row.status), created = str(row.created_at);

      let st = ds.students[sid];
      if (!st) {
        const first = str(row.first_name), last = str(row.last_name);
        st = ds.students[sid] = {
          student_id: sid, name: str(row.full_name) || [first, last].filter(Boolean).join(' ') || str(row.username) || sid,
          first_name: first, last_name: last, username: str(row.username), email: str(row.email),
          labels: [], class_ids: [], mapped_status: 'unmapped', manual: false
        };
      }
      for (const l of splitLabels(row.labels)) {
        if (!st.labels.includes(l)) {
          st.labels.push(l);
          (labelStudents[l] = labelStudents[l] || new Set()).add(sid);
        }
      }
      let ex = ds.exercises[eid];
      if (!ex) ex = ds.exercises[eid] = { exercise_id: eid, title: str(row.name_nl), course_path: dirname(filename), observed_in_catalogue: true };
      else if (!ex.title && str(row.name_nl)) ex.title = str(row.name_nl);

      if (filename && memberNames && !memberNames.has(filename) && !memberNames.has(normName(filename)) && !missSet.has(filename)) {
        missSet.add(filename); v.missingFiles.push(filename);
      }

      if (!subId || !rawStatus || !created) {
        ds.placeholders.push({ student_id: sid, exercise_id: eid, source_filename: filename, metadata_origin: 'info.csv' });
        return;
      }
      const ts = DD.util.parseTimestamp(created);
      if (!ts) {
        v.invalidRows.push({ line, reason_nl: 'Tijdstip niet leesbaar: "' + created + '".' });
        return;
      }
      const key = rawStatus.toLowerCase();
      const status = STATUS_MAP[key] || 'unknown_status';
      // Same submission listed under several course folders (an exercise used in more than one series)
      // differs only in filename: one event, extra paths kept for traceability.
      const sig = [sid, eid, ts.ms, key].join('|');
      if (seen.has(subId)) {
        const first = seen.get(subId);
        if (first.sig !== sig) {
          if (!confSet.has(subId)) { confSet.add(subId); v.conflictingSubmissionIds.push(subId); }
        } else if (first.attempt.source_filename !== filename) {
          (first.attempt.alt_source_filenames = first.attempt.alt_source_filenames || []).push(filename);
          if (!multiSet.has(subId)) { multiSet.add(subId); v.multiPathSubmissionIds.push(subId); }
        } else if (!dupSet.has(subId)) { dupSet.add(subId); v.duplicateSubmissionIds.push(subId); }
        return;
      }
      if (status === 'unknown_status') v.unknownStatuses[rawStatus] = (v.unknownStatuses[rawStatus] || 0) + 1;
      if (!ts.hasOffset) v.timestampsWithoutOffset++;
      const attempt = {
        submission_id: subId, student_id: sid, exercise_id: eid, ms: ts.ms, submitted_at_original: created,
        local_date: DD.util.localDate(ts.ms), raw_status: rawStatus, status, source_filename: filename
      };
      seen.set(subId, { sig, attempt });
      ds.attempts.push(attempt);
    });

    ds.attempts.sort((a, b) => a.ms - b.ms || (a.submission_id < b.submission_id ? -1 : a.submission_id > b.submission_id ? 1 : 0));
    v.attempts = ds.attempts.length;
    v.placeholders = ds.placeholders.length;
    if (ds.attempts.length) {
      v.firstEventMs = ds.attempts[0].ms;
      v.lastEventMs = ds.attempts[ds.attempts.length - 1].ms;
    }
    for (const l of Object.keys(labelStudents)) ds.detectedLabels[l] = labelStudents[l].size;
    return ds;
  }

  async function fromArchive(archive, opts) {
    opts = opts || {};
    const progress = (phase, done, total) => { if (opts.onProgress) opts.onProgress({ phase, done, total }); };
    const entries = (archive.entries || []).filter((e) => !e.isDirectory);
    const names = entries.map((e) => normName(e.name));
    const infos = names.filter((n) => {
      const parts = n.split('/');
      return parts[parts.length - 1].toLowerCase() === 'info.csv' && parts.length <= 2;
    });
    let infoName;
    const root = infos.filter((n) => !n.includes('/'));
    if (root.length === 1) infoName = root[0];
    else if (infos.length === 1) infoName = infos[0];
    else if (infos.length === 0) throw new Error('Geen info.csv gevonden in het ZIP-bestand (in de hoofdmap of één map diep).');
    else throw new Error('Meerdere info.csv-bestanden gevonden (' + infos.join(', ') + '). Pak één export per ZIP-bestand in.');

    progress('info.csv lezen', 0, 1);
    const text = await archive.readText(infoName);
    progress('info.csv verwerken', 0, 1);
    await tick();
    const parsed = DD.csv.parse(text);
    const rows = parsed.rows;

    const memberNames = new Set(names);
    const prefix = infoName.includes('/') ? infoName.slice(0, infoName.lastIndexOf('/') + 1) : '';
    if (prefix) for (const n of names) if (n.startsWith(prefix)) memberNames.add(n.slice(prefix.length));
    const pythonMembers = names.filter((n) => n.toLowerCase().endsWith('.py')).length;

    // Laat de interface ademen bij grote bestanden (fromRows zelf is synchroon en snel).
    for (let i = 0; i < rows.length; i += 2000) { progress('rijen controleren', Math.min(i + 2000, rows.length), rows.length); await tick(); }
    const ds = fromRows(rows, { memberNames, sourceName: opts.sourceName || '', archiveMembers: names.length, pythonMembers });
    for (const e of parsed.errors || []) ds.validation.invalidRows.push({ line: e.line, reason_nl: 'CSV-fout: ' + e.message });
    ds.archive = archive;
    progress('klaar', rows.length, rows.length);
    return ds;
  }

  function fromMappedCsv(rows, mapping, opts) {
    const m = mapping || {};
    const out = rows.map((r) => {
      const o = {
        id: r[m.student], exercise_id: r[m.exercise], submission_id: r[m.submission],
        created_at: r[m.timestamp], status: r[m.status]
      };
      if (m.title) o.name_nl = r[m.title];
      if (m.name) o.full_name = r[m.name];
      if (m.labels) o.labels = r[m.labels];
      return o;
    });
    return fromRows(out, opts || {});
  }

  function applyClassMapping(dataset, config) {
    const classes = ((config && config.classes) || []).filter((c) => c && c.active !== false && !c.archived);
    for (const st of Object.values(dataset.students)) {
      if (st.manual) continue;
      const hit = new Set();
      for (const lab of st.labels) {
        const l = str(lab).toLowerCase();
        if (!l) continue;
        for (const c of classes) {
          if ((c.class_code && str(c.class_code).toLowerCase() === l) || (c.class_id && str(c.class_id).toLowerCase() === l)) hit.add(c.class_id);
        }
      }
      st.class_ids = [...hit];
      st.mapped_status = hit.size === 1 ? 'mapped' : hit.size > 1 ? 'ambiguous' : 'unmapped';
    }
  }

  function setStudentClass(dataset, studentId, classIds, status) {
    const st = dataset.students[studentId];
    if (!st) return;
    st.class_ids = (classIds || []).slice();
    st.mapped_status = status || (st.class_ids.length === 1 ? 'mapped' : st.class_ids.length ? 'ambiguous' : 'unmapped');
    st.manual = true;
  }

  function suggestClasses(dataset, config) {
    const known = new Set();
    for (const c of ((config && config.classes) || [])) {
      if (c.class_code) known.add(str(c.class_code).toLowerCase());
      if (c.class_id) known.add(str(c.class_id).toLowerCase());
    }
    return Object.keys(dataset.detectedLabels).filter((l) => !known.has(l.toLowerCase()))
      .map((l) => ({ label: l, studentCount: dataset.detectedLabels[l], suggested_class_id: 'klas-' + l.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') }));
  }

  DD.importer = { fromRows, fromArchive, fromMappedCsv, applyClassMapping, setStudentClass, suggestClasses, STATUS_MAP };
})(globalThis.DD = globalThis.DD || {});
