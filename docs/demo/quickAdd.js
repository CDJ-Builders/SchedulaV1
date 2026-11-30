'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const QuickAddParser = require('../../frontend/scripts/quickAddParser');
const backendRequire = createRequire(path.resolve(__dirname, '../../backend/package.json'));

const winkNLP = backendRequire('wink-nlp');
const model = backendRequire('wink-eng-lite-web-model');
const runtime = { nlp: winkNLP(model, ['pos']), model };

function readInputs(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  let section = '';
  const inputs = [];
  text.split(/\r?\n/).forEach(line => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      section = trimmed.slice(1, -1).toUpperCase();
      return;
    }
    if (section === 'INPUTS') inputs.push(trimmed);
  });
  return inputs;
}

function normalizedLength(input) {
  return input.normalize('NFKC')
    .replace(/[’‘]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .length;
}

function main() {
  const inputPath = path.resolve(process.argv[2] || path.join(__dirname, 'quickAddInput.txt'));
  const inputs = readInputs(inputPath);
  process.stdout.write('Schedula Quick Add parser demo\n');
  process.stdout.write('Input file: ' + inputPath + '\n');
  process.stdout.write('Parsed ' + inputs.length + ' request(s).\n\n');

  inputs.forEach((input, index) => {
    const analysis = QuickAddParser.buildAnalysis(input, runtime);
    const parsed = QuickAddParser.parseWithAnalysis(input, analysis, {
      now: new Date(2026, 11, 1, 12, 0, 0)
    });
    const length = normalizedLength(input);
    const tokenCount = analysis.records.length;
    const complexityProxy = length + tokenCount * tokenCount;
    process.stdout.write('[' + (index + 1) + '] ' + input + '\n');
    process.stdout.write('  Warm parse: O(L + T^2); L=' + length
      + ', T=' + tokenCount + ', L + T^2 proxy=' + complexityProxy + '\n');
    process.stdout.write(JSON.stringify(parsed, null, 2) + '\n\n');
  });
}

main();
