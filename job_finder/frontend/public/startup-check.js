/* If the page fails to start, say so instead of showing an empty window.

   Two ways it can fail, both leaving the page blank:
   - the page's code doesn't run at all, usually because the window's browser
     engine (Microsoft Edge WebView2) is too old for it;
   - the page's code stops with an error while drawing.

   This file is written in old, plain JavaScript on purpose, and is loaded as
   an ordinary script before the page's code, so it still works on an engine
   too old for the rest. It shows the error and the engine's version, so
   whoever sees it can send a screenshot that says what went wrong. */
(function () {
  var problems = []
  var shown = false

  function engine() {
    var match = /Edg\/([\d.]+)/.exec(navigator.userAgent) || /Chrome\/([\d.]+)/.exec(navigator.userAgent)
    return match ? match[1] : navigator.userAgent
  }

  function line(tag, text, style) {
    var element = document.createElement(tag)
    element.textContent = text
    if (style) element.setAttribute('style', style)
    return element
  }

  function show() {
    var root = document.getElementById('root')
    if (shown || !root || root.children.length > 0) return
    shown = true
    var box = document.createElement('div')
    box.setAttribute('style', 'max-width: 640px; margin: 64px auto; padding: 0 24px; font-family: Segoe UI, sans-serif; line-height: 1.5')
    box.appendChild(line('h2', 'Veri could not start'))
    // Code that didn't run, or that the engine couldn't read, points to an old
    // engine. Any other error is a fault in Veri itself.
    var oldEngine = problems.length === 0 || /SyntaxError|did not run/.test(problems.join(' '))
    if (oldEngine) {
      box.appendChild(line('p', 'The usual fix is updating Microsoft Edge WebView2 Runtime, the part of Windows ' +
        'that draws this window: search for "WebView2 Runtime" on microsoft.com, install it, then open Veri again.'))
      box.appendChild(line('p', 'If that does not help, please send a screenshot of this window to the developer.'))
    } else {
      box.appendChild(line('p', 'Something went wrong while opening the app. Please send a screenshot of this ' +
        'window to the developer, so it can be fixed.'))
    }
    var details = 'WebView2 version: ' + engine()
    for (var i = 0; i < problems.length; i++) {
      details += '\n' + problems[i].split('\n').slice(0, 4).join('\n')  // the first lines say enough
    }
    box.appendChild(line('pre', details, 'white-space: pre-wrap; font-size: 12px; opacity: 0.75'))
    // Beside the page, not inside it, so the page's own code never trips over it.
    document.body.appendChild(box)
  }

  window.addEventListener('error', function (event) {
    var where = event.filename ? ' (' + event.filename.split('/').pop() + ':' + event.lineno + ')' : ''
    problems.push((event.error && event.error.stack) || (event.message + where))
    // Let the page finish what it was doing; show only if it was left empty.
    setTimeout(show, 100)
  })

  // The page draws "Loading…" at once when its code runs. Still empty after
  // a while, with no error at all: its code never ran.
  window.addEventListener('load', function () {
    setTimeout(function () {
      if (problems.length === 0) problems.push('The page code did not run.')
      show()
    }, 10000)
  })
})()
