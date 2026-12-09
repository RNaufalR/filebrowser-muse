import { describe, expect, it } from "vitest";
import { parse } from "csv-parse/browser/esm";
import { filterCsvRows, paginateCsvRows, sortCsvRows } from "@/utils/csvTable";

function parseCsv(
  input: string,
  delimiter: string[] = [",", ";"]
): Promise<string[][]> {
  return new Promise((resolve, reject) => {
    parse(
      input,
      { delimiter, skip_empty_lines: true, relax_column_count: true },
      (err, output) => (err ? reject(err) : resolve(output as string[][]))
    );
  });
}

describe("CSV parser behaviour relied on by the viewer", () => {
  it("parses quoted fields containing the delimiter", async () => {
    const out = await parseCsv('name,note\n"Doe, John","paid, in full"');
    expect(out[1]).toEqual(["Doe, John", "paid, in full"]);
  });

  it("parses escaped quotes inside quoted fields", async () => {
    const out = await parseCsv('a,b\n"say ""hi""",x');
    expect(out[1]).toEqual(['say "hi"', "x"]);
  });

  it("parses newlines inside quoted fields as one field", async () => {
    const out = await parseCsv('a,b\n"line1\nline2",y');
    expect(out).toHaveLength(2);
    expect(out[1]).toEqual(["line1\nline2", "y"]);
  });

  it("parses semicolon and tab delimiters", async () => {
    expect(await parseCsv("a;b\n1;2", [";"])).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
    expect(await parseCsv("a\tb\n1\t2", ["\t"])).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("keeps empty values as empty strings", async () => {
    const out = await parseCsv("a,b,c\n,2,");
    expect(out[1]).toEqual(["", "2", ""]);
  });
});

describe("filterCsvRows", () => {
  const rows = [
    ["Alice", "Berlin"],
    ["bob", "Paris"],
    ["Carol", "berlin"],
  ];
  it("matches case-insensitively across cells", () => {
    expect(filterCsvRows(rows, "BERLIN")).toHaveLength(2);
    expect(filterCsvRows(rows, "bob")).toEqual([["bob", "Paris"]]);
  });
  it("returns all rows for an empty query", () => {
    expect(filterCsvRows(rows, "  ")).toBe(rows);
  });
});

describe("sortCsvRows", () => {
  it("sorts numerically when both cells are numbers", () => {
    const rows = [["10"], ["2"], ["1"]];
    expect(sortCsvRows(rows, 0, "asc").map((r) => r[0])).toEqual([
      "1",
      "2",
      "10",
    ]);
    expect(sortCsvRows(rows, 0, "desc").map((r) => r[0])).toEqual([
      "10",
      "2",
      "1",
    ]);
  });
  it("does not mutate the source rows", () => {
    const rows = [["b"], ["a"]];
    sortCsvRows(rows, 0, "asc");
    expect(rows.map((r) => r[0])).toEqual(["b", "a"]);
  });
});

describe("paginateCsvRows", () => {
  it("slices pages and clamps out-of-range pages", () => {
    const rows = Array.from({ length: 250 }, (_, i) => [String(i)]);
    const p1 = paginateCsvRows(rows, 1, 100);
    expect(p1.rows).toHaveLength(100);
    expect(p1.totalPages).toBe(3);
    const p9 = paginateCsvRows(rows, 9, 100);
    expect(p9.page).toBe(3);
    expect(p9.rows).toHaveLength(50);
  });
  it("handles empty datasets", () => {
    const p = paginateCsvRows([], 5, 100);
    expect(p.totalPages).toBe(1);
    expect(p.rows).toEqual([]);
  });
});
