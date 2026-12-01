const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { createBot, loadData } = require("../bot");

const bot = () => createBot(loadData(path.join(__dirname, "fixtures")));

test("greeting shows the list with phone numbers", () => {
  const r = bot()("u1", "Hi");
  assert.match(r, /Test BBQ House/);
  assert.match(r, /0300 0000001/);
});

test("number shows contact, map and menu", () => {
  const r = bot()("u1", "1");
  assert.match(r, /Contact:\* 0300 0000001/);
  assert.match(r, /maps\.google\.com/);
  assert.match(r, /Chicken Tikka — Rs 650/);
});

test("restaurant without phone or menu says so", () => {
  const r = bot()("u1", "2");
  assert.match(r, /Not listed on Google/);
  assert.match(r, /Menu:\* Not added yet/);
});

test("search finds a dish from the menu", () => {
  assert.match(bot()("u1", "biryani"), /Test BBQ House/);
});

test("delivery filter", () => {
  const r = bot()("u1", "delivery");
  assert.match(r, /Test BBQ House/);
  assert.doesNotMatch(r, /River Cafe/);
});

test("out-of-range number and no match", () => {
  assert.match(bot()("u1", "99"), /between 1 and 2/);
  assert.match(bot()("u1", "sushi"), /nothing matched/);
});

test("page command works without remembered state", () => {
  assert.match(bot()("u1", "page 1"), /Test BBQ House/);
  assert.match(bot()("u2", "page 5"), /That's all the restaurants/);
});
