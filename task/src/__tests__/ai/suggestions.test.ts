import { convertFindingsToComments, extractLineNumber, Finding } from '../../ai/reviewer';

const diff = `diff --git a/app.py b/app.py
--- a/app.py
+++ b/app.py
@@ -10,3 +10,4 @@ def run():
 def run():
-    x = 1
+    password = "abc"
+    y = 2
     return x
`;

const finding = (over: Partial<Finding>): Finding => ({
  severity: 'high', category: 'security', title: 'T', description: 'D',
  file: 'app.py', diffLines: '+    password = "abc"', ...over,
});
const convert = (over: Partial<Finding>) => convertFindingsToComments([finding(over)], diff)[0];

describe('committable suggestions', () => {
  it('puts prose in the comment body, never in the suggestion', () => {
    const c = convert({ suggestion: 'Load the password from the environment.' });
    expect(c.suggestion).toBeUndefined();
    expect(c.body).toContain('**How to fix:** Load the password from the environment.');
  });

  it('offers exact replacement code and restores lost indentation', () => {
    const c = convert({ replacementCode: 'password = os.environ["PW"]' });
    expect(c.line).toBe(11);
    expect(c.suggestion).toBe('    password = os.environ["PW"]');
  });

  it.each([
    ['several quoted lines', { diffLines: '+    password = "abc"\n+    y = 2' }],
    ['a deleted line', { diffLines: '-    x = 1' }],
    ['an unchanged line', { diffLines: ' def run():' }],
  ])('withholds the suggestion for %s', (_n, over) => {
    expect(convert({ replacementCode: 'z = 3', ...over })?.suggestion).toBeUndefined();
  });

  it.each(['', '```py\nz\n```', '    password = "abc"'])('withholds unusable code %j', (replacementCode) => {
    expect(convert({ replacementCode }).suggestion).toBeUndefined();
  });

  it('does not anchor to a deleted file that follows the target file', () => {
    const d = `${diff}diff --git a/old.py b/old.py\n--- a/old.py\n+++ /dev/null\n@@ -1,1 +0,0 @@\n-gone\n`;
    expect(extractLineNumber(d, 'app.py', '-gone')).toBeNull();
  });
});
