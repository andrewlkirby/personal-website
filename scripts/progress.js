// Minimal, dependency-free single-line terminal progress bar.
function createProgressBar(total, label = '') {
  const width = 28;
  let current = 0;
  const isTTY = Boolean(process.stdout.isTTY);
  const logEvery = Math.max(1, Math.floor(total / 20));

  function render(extra) {
    const pct = total > 0 ? Math.min(1, current / total) : 1;
    const filled = Math.round(width * pct);
    const bar = '='.repeat(filled) + '-'.repeat(width - filled);
    const pctStr = String(Math.round(pct * 100)).padStart(3, ' ');
    const line = `${label}[${bar}] ${pctStr}% (${current}/${total})${extra ? ' ' + extra : ''}`;
    if (isTTY) {
      process.stdout.write('\r' + line.padEnd((process.stdout.columns || 80) - 1));
    } else if (current === total || current % logEvery === 0) {
      // Non-TTY output (piped/logged): occasional lines instead of \r spam.
      console.log(line);
    }
  }

  return {
    tick(extra) {
      current = Math.min(total, current + 1);
      render(extra);
    },
    done() {
      current = total;
      render();
      if (isTTY) process.stdout.write('\n');
    },
  };
}

module.exports = { createProgressBar };
