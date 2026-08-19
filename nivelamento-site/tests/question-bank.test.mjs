import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const bank = JSON.parse(await readFile(new URL("app/data/questions.json", root), "utf8"));
const questions = bank.placement_test;
const levels = ["A1", "A2", "A2+", "B1", "B1+", "B2"];
const skills = ["Reading", "Listening", "Writing", "Speaking"];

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
