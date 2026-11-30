'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { examples } = require('../../frontend/scripts/quickAddExamples');

const lines = [
  '# Schedula Quick Add demo inputs (generated from quickAddExamples.js)',
  '# Run: npm --prefix backend run generate:quick-add-demo',
  '# Run the parser demo: python docs/demo/quickAdd.py or node docs/demo/quickAdd.js',
  '',
  '[EXISTING_SCHEDULE]',
  'Monday    | 09:00-10:30 | onsite | CS 301',
  'Wednesday | 09:00-10:30 | onsite | CS 301',
  'Tuesday   | 11:00-12:30 | online | Math 210',
  '',
  '[INPUTS]',
  ...examples.map(example => example.text)
];
const outputPath = path.resolve(__dirname, '../../docs/demo/quickAddInput.txt');
fs.writeFileSync(outputPath, lines.join('\n') + '\n', 'utf8');
process.stdout.write('Wrote ' + examples.length + ' Quick Add examples to ' + outputPath + '\n');
