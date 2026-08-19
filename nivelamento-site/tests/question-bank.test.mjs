import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const bank = JSON.parse(await readFile(new URL("app/data/questions.json", root), "utf8"));
const questions = bank.placement_test;
const levels = ["A1", "A2", "A2+", "B1", "B1+", "B2"];
const skills = ["Reading", "Listening", "Writing", "Speaking"];

function normalizeQuestionText(value) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/^(audio transcript:|read the text:|read the message:)\s*/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function questionSignature(question) {
  if (["Reading", "Listening"].includes(question.item_skill)) {
    return `${normalizeQuestionText(question.question_data.stimulus)}|${normalizeQuestionText(question.question_data.question)}`;
  }
  return normalizeQuestionText(question.question_data.prompt);
}

test("ships a balanced question sample", () => {
  assert.equal(questions.length, 120);
  assert.equal(new Set(questions.map((question) => question.question_id)).size, questions.length);
  for (const level of levels) {
    for (const skill of skills) {
      assert.equal(questions.filter((question) => question.level === level && question.item_skill === skill).length, 5);
    }
  }
});

test("keeps GSE and lexical traceability", () => {
  for (const question of questions) {
    assert.match(question.gse_reference, /^GSE \d+/);
    assert.match(question.vocabulary_reference, /^English Vocabulary in Use/);
    assert.ok(question.theme);
    assert.ok(question.subtheme);
    if (["Reading", "Listening"].includes(question.item_skill)) {
      assert.deepEqual(Object.keys(question.question_data.options), ["A", "B", "C", "D"]);
      assert.match(question.question_data.correct_answer, /^[A-D]$/);
    } else {
      assert.ok(question.question_data.prompt);
      assert.ok(question.question_data.expected_criteria);
    }
  }
});

test("supports a 20-question session without repeated content or objectives", () => {
  for (const startingLevel of levels) {
    const usedIds = new Set();
    const usedObjectives = new Set();
    const usedSignatures = new Set();

    for (let index = 0; index < 20; index += 1) {
      const skill = skills[index % skills.length];
      const available = questions.filter((question) =>
        question.item_skill === skill
        && !usedIds.has(question.question_id)
        && !usedObjectives.has(question.objective_id)
        && !usedSignatures.has(questionSignature(question)),
      );
      const targetIndex = levels.indexOf(startingLevel);
      const distance = Math.min(...available.map((question) => Math.abs(levels.indexOf(question.level) - targetIndex)));
      const selected = available.find((question) => Math.abs(levels.indexOf(question.level) - targetIndex) === distance);

      assert.ok(selected, `No unique ${skill} item remained from ${startingLevel} at position ${index + 1}`);
      usedIds.add(selected.question_id);
      usedObjectives.add(selected.objective_id);
      usedSignatures.add(questionSignature(selected));
    }

    assert.equal(usedIds.size, 20);
    assert.equal(usedObjectives.size, 20);
    assert.equal(usedSignatures.size, 20);
  }
});
