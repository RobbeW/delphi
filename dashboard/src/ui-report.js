/* Leerlingkaart: keuze van precies één leerling, voorbeeld en afdrukken. */
(function (DD) {
  'use strict';
  const U = DD.util;

  // A4 in CSS-pixels bij 96 dpi (210 x 297 mm); het voorbeeld wordt geschaald naar de beschikbare breedte.
  const SHEET_W = 794;
  const SHEET_H = 1123;

  const BUILD_ERROR_NL = 'Kaart kon niet worden opgebouwd.';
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

  function selectedEvaluation() {
    return DD.app.currentEvaluation();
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
    const win = app.currentWindow();
    const evaluation = selectedEvaluation();

    // Model en voorbeeld: fouten worden getoond als Nederlandse melding, nooit als ruwe foutmelding.
    let model = null;
    let html = null;
    let buildError = false;
    try {
      model = DD.report.buildCardModel(s.engine, {
        studentId,
        window: win,
        evaluation
      });
      html = DD.report.renderPrintHtml(model);
    } catch (err) {
      console.error(err);
      buildError = true;
      model = null;
      html = null;
    }

    // Bedieningselementen
    const studentSelect = U.h('select', {
      id: 'report-student',
      onChange: (e) => app.setState({ studentId: e.target.value })
    }, ids.map((id) => U.h('option', { value: id, selected: id === studentId }, studentName(s, id))));

    const controls = U.h('div', { class: 'card report-controls' },
      U.h('label', { class: 'field' }, U.h('span', null, 'Leerling'), studentSelect));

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
          type: 'button', class: 'btn btn-primary', disabled: !html,
          onClick: () => printCard(html)
        }, 'Afdrukken')));

    root.appendChild(U.h('div', { class: 'report-layout' }, controls, preview));
    container.appendChild(root);

    lastSheet = sheet;
    fitSheet(sheet);
  }

  DD.views = DD.views || {};
  DD.views.report = { label_nl: 'Leerlingkaart', render };
})(globalThis.DD = globalThis.DD || {});
