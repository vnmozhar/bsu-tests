# Test import and export formats

The editor uses JSON as the canonical format. CSV is supported for the current simple single-select and multi-select questions.

## JSON package

Download [the version 1 JSON template](../public/templates/test-import.v1.json). A package has this shape:

```json
{
  "format": "quiz-portal-tests",
  "schemaVersion": 1,
  "tests": [
    {
      "subject": "Example subject",
      "title": "Example test",
      "questions": [
        {
          "id": 1,
          "question": "Question text",
          "selection": "single",
          "options": {
            "A": "First option",
            "B": "Second option"
          },
          "correct_answer": ["A"],
          "explanation": "Why this is correct"
        }
      ]
    }
  ]
}
```

- `format` and `schemaVersion` identify the contract; do not omit them.
- `tests` contains one or more tests. Each test requires a subject, title, and questions.
- Question IDs must be positive integers unique within a test.
- `selection` is `single` or `multiple`. Option keys are short letters, numbers, `_` or `-`; answers refer to those keys.
- `testBankId` and `testId` are optional export metadata. An exported test ID can update a draft only when the package is imported back into the same bank and tenant. Imports into another tenant create new drafts, even when both tenants share a bank.

## CSV

Download [the version 1 CSV template](../public/templates/test-import.v1.csv). The first row must contain these columns, in order:

```text
testBankId,testId,subject,title,questionId,question,selection,options_json,correct_answer_json,explanation
```

Each subsequent row represents one question. Rows with the same `testId` belong to one test; when `testId` is blank, rows with the same subject and title are grouped together. `options_json` is a JSON object and `correct_answer_json` is a JSON array, both quoted and escaped according to CSV rules. `testBankId` and `testId` are export metadata and may be left blank for new imports.

CSV is limited to the supported simple question types. Use JSON for nested or more complex question structures as they are introduced.

## Import behavior

The editor validates the complete file before writing anything and shows a preview of the tests and question counts. The server assigns each imported test to the active tenant and records the authenticated identity as its author; ownership cannot be overridden by file metadata. Confirming the import creates or updates drafts only; it does not publish them. Review each draft and explicitly publish it when ready. The import limits are 2 MB per file, 100 tests and 5,000 questions per package.
