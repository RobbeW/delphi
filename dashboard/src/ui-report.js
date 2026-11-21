/* Leerlingkaart als PDF: keuze van precies één leerling, voorbeeld, PDF-download en afdrukken (CONTRACTS.md §6, §8). */
(function (DD) {
  'use strict';
  const U = DD.util;

  // A4 in CSS-pixels bij 96 dpi (210 x 297 mm); het voorbeeld wordt geschaald naar de beschikbare breedte.
  const SHEET_W = 794;
  const SHEET_H = 1123;

  const WARNING_NL = 'Geen gemeten studietijd; buiten lesuren is niet noodzakelijk thuis.';
  const PROVISIONAL_NL = 'Voorlopig: tijdstip aankondiging onbekend';
  const BUILD_ERROR_NL = 'Kaart kon niet worden opgebouwd.';
  const PDF_ERROR_NL = 'PDF maken mislukt.';
  const PRINT_ERROR_NL = 'Afdrukken mislukt.';

  // Houdt bij welk voorbeeldblad moet worden geschaald bij een wijziging van de vensterbreedte.
  let lastSheet = null;

  function fitSheet(sheet) {
    const frame = sheet && sheet.querySelector('iframe');
    if (!frame) return;
    const w = sheet.clientWidth;
    if (!w) return;
    frame.style.transform = `scale(${w / SHEET_W})`;
  }
  if (typeof globalThis.addEventListener === 'function') {
    globalThis.addEventListener('resize', () => { if (lastSheet) fitSheet(lastSheet); });
  }

  function studentName(s, id) {
    const st = s.dataset && s.dataset.students && s.dataset.students[id];
    return (st && st.name) || id;
  }

  function selectedEvaluation(s) {
    if (s.ui.windowMode !== 'evaluation') return null;
    return (s.config.evaluations || []).find((e) => e.evaluation_id === s.ui.evaluationId) || null;
  }

  function spanAvailable(s) {
    return !s.config.preferences || s.config.preferences.activity_span_enabled !== false;
  }

  function spanChecked(s) {
    if (!spanAvailable(s)) return false;
    if (typeof s.ui.reportIncludeSpan === 'boolean') return s.ui.reportIncludeSpan;
    return !!(s.config.preferences && s.config.preferences.include_activity_span_on_pdf !== false);
  }

  function lensOf(s) {
    const l = s.ui.reportLens || {};
    return { inside: l.inside !== false, outside: l.outside !== false };
  }

  function emptyNoData(app) {
    return U.h('div', { class: 'empty' },
      U.h('p', null, 'Nog geen gegevens geïmporteerd.'),
      U.h('button', { type: 'button', class: 'btn btn-primary', onClick: () => app.navigate('import') }, 'Importeren'));
  }

  function emptyNoStudents(app, text) {
    return U.h('div', { class: 'empty' },
      U.h('p', null, text),
      U.h('button', { type: 'button', class: 'btn', onClick: () => app.navigate('settings') }, 'Naar Instellingen'));
  }

  function downloadPdf(model) {
    try {
      const bytes = DD.report.renderPdf(model);
      U.download(DD.report.filename(model), bytes, 'application/pdf');
    } catch (err) {
      console.error(err);
      DD.app.toast(PDF_ERROR_NL, 'error');
    }
  }

  function printCard(html) {
    try {
      const old = document.getElementById('report-print-frame');
      if (old) old.remove();
      const frame = U.h('iframe', {
        id: 'report-print-frame',
        title: 'Afdrukken leerlingkaart',
        'aria-hidden': 'true',
        tabindex: '-1',
        style: 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0',
        srcdoc: html,
        onLoad: () => {
          try {
            frame.contentWindow.focus();
            frame.contentWindow.print();
          } catch (err) {
            console.error(err);
            DD.app.toast(PRINT_ERROR_NL, 'error');
          } finally {
            setTimeout(() => frame.remove(), 1000);
          }
        }
      });
      document.body.appendChild(frame);
    } catch (err) {
      console.error(err);
      DD.app.toast(PRINT_ERROR_NL, 'error');
    }
  }

  function render(container, ctx) {
    const s = (ctx && ctx.state) || DD.state;
    const app = (ctx && ctx.app) || DD.app;
    const root = U.h('section', { class: 'v-report', 'aria-labelledby': 'report-title' });
    root.appendChild(U.h('h2', { id: 'report-title' }, 'Leerlingkaart'));

    if (!s.dataset || !s.engine) {
      root.appendChild(emptyNoData(app));
      container.appendChild(root);
      return;
    }

    const classId = s.ui.classId;
    if (!classId) {
      root.appendChild(emptyNoStudents(app, 'Geen klas gekozen.'));
      container.appendChild(root);
      return;
    }

    let ids = [];
    try {
      ids = s.engine.studentIds(classId) || [];
    } catch (err) {
      console.error(err);
      ids = [];
    }
    if (!ids.length) {
      root.appendChild(emptyNoStudents(app, 'Geen leerlingen in deze klas.'));
      container.appendChild(root);
      return;
    }

    const studentId = ids.includes(s.ui.studentId) ? s.ui.studentId : ids[0];
    const showName = !!s.ui.reportShowName;
    const span = spanChecked(s);
    const lens = lensOf(s);
    const win = app.currentWindow();
    const evaluation = selectedEvaluation(s);

    // Model en voorbeeld: fouten worden getoond als Nederlandse melding, nooit als ruwe foutmelding.
    let model = null;
    let html = null;
    let buildError = false;
    try {
      model = DD.report.buildCardModel(s.engine, {
        studentId,
        window: win,
        evaluation,
        showName,
        pseudonym: null,
        includeActivitySpan: span,
        lens: { inside: lens.inside, outside: lens.outside }
      });
      html = DD.report.renderPrintHtml(model);
    } catch (err) {
      console.error(err);
      buildError = true;
      model = null;
      html = null;
    }
    const provisional = !!(win && win.provisional) || !!(model && model.provisional);

    // Bedieningselementen
    const studentSelect = U.h('select', {
      id: 'report-student',
      onChange: (e) => app.setState({ studentId: e.target.value })
    }, ids.map((id) => U.h('option', { value: id, selected: id === studentId }, studentName(s, id))));

    const nameMode = (value, label, checked) => U.h('label', { class: 'report-option' },
      U.h('input', {
        type: 'radio', name: 'report-name-mode', value, checked,
        onChange: () => app.setState({ reportShowName: value === 'name' })
      }),
      U.h('span', null, label));

    const spanOn = spanAvailable(s);
    const spanBox = U.h('input', {
      type: 'checkbox', id: 'report-span', checked: span, disabled: !spanOn,
      onChange: (e) => app.setState({ reportIncludeSpan: e.target.checked })
    });

    const lensBox = (key, label, checked) => U.h('label', { class: 'report-option' },
      U.h('input', {
        type: 'checkbox', checked,
        onChange: (e) => app.setState({ reportLens: Object.assign({}, lens, { [key]: e.target.checked }) })
      }),
      U.h('span', null, label));

    const controls = U.h('div', { class: 'card report-controls' },
      U.h('label', { class: 'field' }, U.h('span', null, 'Leerling'), studentSelect),
      U.h('fieldset', null,
        U.h('legend', null, 'Weergave'),
        nameMode('pseudonym', 'Pseudoniem', !showName),
        nameMode('name', 'Naam', showName)),
      U.h('fieldset', null,
        U.h('legend', null, 'Opties'),
        U.h('label', { class: 'report-option' }, spanBox,
          U.h('span', null, 'Activiteitsspanne', spanOn ? null : U.h('small', null, ' (uit)'))),
        lensBox('inside', 'Tijdens lessen', lens.inside),
        lensBox('outside', 'Buiten lessen', lens.outside))
    );

    // Voorbeeld
    const sheet = U.h('div', { class: 'report-sheet' });
    if (html != null) {
      sheet.appendChild(U.h('iframe', {
        title: 'Voorbeeld leerlingkaart',
        sandbox: '',
        srcdoc: html
      }));
    }
    const preview = U.h('div', { class: 'report-preview' },
      buildError ? U.h('div', { class: 'caveat', role: 'alert' }, BUILD_ERROR_NL) : null,
      sheet,
      U.h('div', { class: 'toolbar report-actions' },
        U.h('button', {
          type: 'button', class: 'btn btn-primary', disabled: !model,
          onClick: () => downloadPdf(model)
        }, 'PDF downloaden'),
        U.h('button', {
          type: 'button', class: 'btn', disabled: !html,
          onClick: () => printCard(html)
        }, 'Afdrukken')));

    root.appendChild(U.h('div', { class: 'caveat', role: 'note' }, WARNING_NL));
    root.appendChild(U.h('div', { class: 'report-layout' }, controls, preview));
    container.appendChild(root);

    lastSheet = sheet;
    fitSheet(sheet);
  }

  DD.views = DD.views || {};
  DD.views.report = { label_nl: 'Leerlingkaart PDF', render };
})(globalThis.DD = globalThis.DD || {});
