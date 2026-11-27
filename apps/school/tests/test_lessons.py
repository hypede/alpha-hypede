import os
import tempfile
import unittest

from hypede_school import lessons


class Content(unittest.TestCase):
    """Русские и английские уроки совпадают по устройству и без ошибок."""

    def setUp(self):
        self.ru = lessons.load("ru")
        self.en = lessons.load("en")

    def test_same_structure(self):
        self.assertEqual([l["id"] for l in self.ru], [l["id"] for l in self.en])
        for ru, en in zip(self.ru, self.en):
            self.assertEqual([s["type"] for s in ru["steps"]], [s["type"] for s in en["steps"]], ru["id"])

    def test_steps_are_valid(self):
        for lang in (self.ru, self.en):
            ids = set()
            for lesson in lang:
                self.assertNotIn(lesson["id"], ids)
                ids.add(lesson["id"])
                for key in ("title", "summary", "icon", "steps"):
                    self.assertTrue(lesson.get(key), (lesson["id"], key))
                for step in lesson["steps"]:
                    self.assertIn(step["type"], lessons.STEP_TYPES)
                    if step["type"] == "task":
                        self.assertTrue(step["answers"] and step["prompt"] and step["hint"])
                    if step["type"] == "quiz":
                        self.assertTrue(0 <= step["answer"] < len(step["options"]))
                    if step["type"] == "command":
                        self.assertTrue(step["command"] and step["explain"])

    def test_quiz_answers_match(self):
        for ru, en in zip(self.ru, self.en):
            for a, b in zip(ru["steps"], en["steps"]):
                if a["type"] == "quiz":
                    self.assertEqual(a["answer"], b["answer"], ru["id"])


class Checking(unittest.TestCase):
    def test_check(self):
        self.assertTrue(lessons.check("  ls   -la ", ["ls -la"]))
        self.assertTrue(lessons.check("$ pwd", ["pwd"]))
        self.assertTrue(lessons.check("grep 'error' log.txt", ['grep "error" log.txt']))
        self.assertFalse(lessons.check("", ["pwd"]))
        self.assertFalse(lessons.check("cd", ["cd .."]))

    def test_language(self):
        old = {k: os.environ.get(k) for k in ("LANGUAGE", "LC_ALL", "LC_MESSAGES", "LANG")}
        try:
            for k in old:
                os.environ.pop(k, None)
            os.environ["LANG"] = "uk_UA.UTF-8"
            self.assertEqual(lessons.language(), "ru")
            os.environ["LANGUAGE"] = "en_US"
            self.assertEqual(lessons.language(), "en")
        finally:
            for k, v in old.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v


class Saving(unittest.TestCase):
    def test_progress_round_trip(self):
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "school.json")
            p = lessons.Progress(path)
            p.set_step("folders", 3)
            p.finish("terminal")
            q = lessons.Progress(path)
            self.assertEqual(q.done, {"terminal"})
            self.assertEqual(q.step("folders"), 3)
            q.finish("folders")
            self.assertEqual(lessons.Progress(path).step("folders"), 0)


if __name__ == "__main__":
    unittest.main()
