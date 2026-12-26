/* ScholarBot demo tutor — a JavaScript port of lib/local-tutor.ts.
 *
 * Same approach as the backend offline tutor: strip the lesson HTML,
 * rank its sentences against the student's question, and build a
 * structured, extractive answer. It is deliberately honest about being
 * a local demo tutor and never pretends to be a hosted AI model.
 * When the demo is pointed at a deployed ScholarBot backend, the real
 * /api/ai/chat endpoint (OpenAI or its own local fallback) is used
 * instead; see the API settings in the demo header.
 */
(function () {
  'use strict';

  var STOPWORDS = new Set(
    (
      'a an the and or but if then else of at by for with about into through ' +
      'after over between out against during without before under around among ' +
      'i you he she it we they me him her us them my your his its our their ' +
      'what why how when where which who whom whose is are was were be been ' +
      'being do does did done have has had having can could should would may ' +
      'might must shall will just please explain tell give show help understand ' +
      'this that these those there here as to from in on not no yes so than too very'
    ).split(' ')
  );

  function stripHtml(html) {
    return String(html || '')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function sentences(text) {
    return text
      .split(/(?<=[.!?])\s+(?=[A-Z0-9])/)
      .map(function (s) { return s.trim(); })
      .filter(function (s) { return s.length >= 25; });
  }

  function keywords(text) {
    var seen = new Set();
    String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, ' ')
      .split(/\s+/)
      .forEach(function (w) {
        if (w.length > 2 && !STOPWORDS.has(w)) seen.add(w);
      });
    return Array.from(seen);
  }

  function relevantPassages(question, content, limit) {
    limit = limit || 3;
    var terms = keywords(question);
    var pool = sentences(stripHtml(content));
    if (pool.length === 0) return [];
    if (terms.length === 0) return pool.slice(0, limit);
    var scored = pool.map(function (sentence, index) {
      var lower = sentence.toLowerCase();
      var score = 0;
      terms.forEach(function (term) {
        if (lower.indexOf(term) !== -1) score += 2;
        var stem = term.replace(/(ing|ed|es|s)$/, '');
        if (stem.length > 3 && stem !== term && lower.indexOf(stem) !== -1) score += 1;
      });
      return { sentence: sentence, score: score, index: index };
    });
    var hits = scored
      .filter(function (s) { return s.score > 0; })
      .sort(function (a, b) { return b.score - a.score || a.index - b.index; })
      .slice(0, limit)
      .sort(function (a, b) { return a.index - b.index; })
      .map(function (s) { return s.sentence; });
    return hits.length > 0 ? hits : pool.slice(0, limit);
  }

  function tryArithmetic(message) {
    var match = String(message).match(
      /-?\d+(?:\.\d+)?(?:\s*[-+*/^%]\s*\(?\s*-?\d+(?:\.\d+)?\s*\)?)+/
    );
    if (!match) return null;
    var expr = match[0].replace(/\^/g, '**');
    if (!/^[\d\s.+\-*/%()]+$/.test(expr)) return null;
    try {
      var value = Function('"use strict"; return (' + expr + ')')();
      return typeof value === 'number' && Number.isFinite(value) ? value : null;
    } catch (e) {
      return null;
    }
  }

  function selfCheck(context, passages) {
    var topic = context.lessonTitle || context.courseTitle || 'this topic';
    if (passages.length > 0) {
      return (
        'Self-check: in your own words, how would you explain the main idea of "' +
        topic +
        '" to a classmate? If you can do that without looking, you have got it.'
      );
    }
    return (
      'Self-check: what is the one idea from "' +
      topic +
      '" you could teach someone else right now?'
    );
  }

  /**
   * generateLocalTutorResponse(message, history, context)
   * history: [{role:'user'|'assistant', content:string}]
   * context: {courseTitle, courseDescription, lessonTitle,
   *           lessonDescription, lessonContent}
   * Returns markdown-ish text (the demo renders **bold** and > quotes).
   */
  function generateLocalTutorResponse(message, history, context) {
    history = history || [];
    context = context || {};
    var question = String(message || '').trim();
    var lower = question.toLowerCase();
    var header =
      '_(Local tutor — demo mode, answering from your course material.)_\n\n';

    var arithmetic = tryArithmetic(question);
    if (arithmetic !== null && /\d/.test(question)) {
      return (
        header +
        'That works out to **' + arithmetic + '**.\n\n' +
        'Want me to walk through the steps, or shall we get back to the lesson?'
      );
    }

    if (/^(hi|hello|hey|yo)\b/.test(lower)) {
      var where = context.lessonTitle
        ? ' You are on **' + context.lessonTitle + '**' +
          (context.courseTitle ? ' in ' + context.courseTitle : '') + '.'
        : '';
      return (
        header +
        'Hey!' + where +
        ' Ask me to explain a concept from the lesson, summarize it, ' +
        'give an example, or quiz you — I answer from the lesson content itself.'
      );
    }

    var content = context.lessonContent || '';
    var wantsSummary = /\b(summar|overview|recap|tl;?dr|key points|main idea)\b/.test(lower);
    var wantsQuiz = /\b(quiz|test me|question me|practice)\b/.test(lower);
    var wantsExample = /\b(example|instance|real[- ]world)\b/.test(lower);

    if (content) {
      var passages = relevantPassages(
        wantsSummary
          ? (context.lessonTitle || '') + ' ' + (context.lessonDescription || '')
          : question,
        content,
        wantsSummary ? 4 : 3
      );

      if (wantsQuiz && passages.length > 0) {
        var passage = passages[0];
        var terms = keywords(passage).filter(function (w) { return w.length > 4; });
        var blanked =
          terms.length > 0
            ? passage.replace(new RegExp('\\b' + terms[0] + '\\b', 'i'), '______')
            : passage;
        return (
          header +
          'Quiz time, from **' + (context.lessonTitle || 'the lesson') + '**:\n\n' +
          '> ' + blanked + '\n\n' +
          "What word fills the blank? Reply with your answer and I'll check it against the lesson."
        );
      }

      var lastAssistant = null;
      for (var i = history.length - 1; i >= 0; i--) {
        if (history[i].role === 'assistant') { lastAssistant = history[i]; break; }
      }
      if (lastAssistant && lastAssistant.content.indexOf('What word fills the blank?') !== -1) {
        var answer = keywords(question)[0];
        var correct =
          answer && stripHtml(content).toLowerCase().indexOf(answer) !== -1;
        return (
          header +
          (correct
            ? '✅ Correct — "' + answer + '" is right there in the lesson. Nicely done.'
            : 'Not quite — "' + question + '" does not appear in this lesson. Re-read the passage above and try again, or ask me to explain it.') +
          '\n\n' + selfCheck(context, passages)
        );
      }

      if (passages.length > 0) {
        var intro = wantsSummary
          ? 'Here is the core of **' + (context.lessonTitle || 'this lesson') + '**:'
          : wantsExample
            ? 'From **' + (context.lessonTitle || 'the lesson') + '**, the most relevant part is:'
            : 'Good question. Here is what **' + (context.lessonTitle || 'the lesson') + '** says about that:';
        var body = passages.map(function (p) { return '> ' + p; }).join('\n\n');
        var closing = wantsExample
          ? '\n\nTry applying that to a tiny example of your own — if you write one out, I can check it against the lesson.'
          : '\n\n' + selfCheck(context, passages);
        return header + intro + '\n\n' + body + closing;
      }
    }

    var topic = keywords(question).slice(0, 3).join(' ') || 'that';
    return (
      header +
      'I can help you work through **' + topic + '**, but in demo mode I answer ' +
      'from course material rather than general knowledge, and I do not have a ' +
      'lesson open here to quote from.\n\n' +
      'Two ways forward:\n' +
      '1. Open a lesson and ask me there — I will explain, summarize, give ' +
      'examples, and quiz you from its exact content.\n' +
      '2. Tell me what you already know about ' + topic + ' and where it stops ' +
      'making sense, and we will build the explanation step by step.\n\n' +
      selfCheck(context, [])
    );
  }

  window.ScholarBotTutor = {
    stripHtml: stripHtml,
    sentences: sentences,
    keywords: keywords,
    relevantPassages: relevantPassages,
    tryArithmetic: tryArithmetic,
    generateLocalTutorResponse: generateLocalTutorResponse,
  };
})();
