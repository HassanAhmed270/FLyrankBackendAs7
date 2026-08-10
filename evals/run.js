import fs from "fs";

const cases = JSON.parse(
  fs.readFileSync("./evals/cases.json", "utf-8")
);

let matched = 0;

console.log("Running", cases.length, "evaluation cases...\n");

for (const testCase of cases) {
  try {
    const response = await fetch(
      "http://localhost:3000/evaluate",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          candidate: testCase.candidate,
        }),
      }
    );

    const body = await response.json();

    const actual =
      body.relevant_skills ?? [];

    const expected =
      testCase.expected_relevant_skills;

    const actualSorted = [...actual].sort();
    const expectedSorted = [...expected].sort();

    const isMatch =
      JSON.stringify(actualSorted) ===
      JSON.stringify(expectedSorted);

    if (isMatch) {
      matched++;
      console.log(`✓ Case ${testCase.id} matched`);
    } else {
      console.log(`✗ Case ${testCase.id} failed`);
      console.log("  Expected:", expected);
      console.log("  Received:", actual);
    }
  } catch (error) {
    console.log(`✗ Case ${testCase.id} failed`);
    console.log("  Error:", error.message);
  }
}

const percentage =
  (matched / cases.length) * 100;

console.log("\n-------------------------");
console.log(`Matched: ${matched}/${cases.length}`);
console.log(`Score: ${percentage}%`);
console.log("-------------------------");