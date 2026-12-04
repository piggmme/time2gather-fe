import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

RUNNER = Path(__file__).resolve().parents[1] / '.agents/skills/time2gather-preflight/scripts/release-check.py'


class ReleaseCheckTest(unittest.TestCase):
    def test_local_failure_reports_first_error_without_invoking_codex(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            (root / 'scripts').mkdir()
            (root / 'scripts/frontend_preflight.py').write_text(
                "from pathlib import Path\n"
                "Path('failed.log').write_text('PASS before\\nError: first failure\\nError: teardown\\n')\n"
                "print('Preflight blocked: browser checks failed (1). Log: failed.log')\n"
                "raise SystemExit(1)\n"
            )
            result = subprocess.run(
                [sys.executable, RUNNER, 'run'], cwd=root, capture_output=True, text=True,
                env={'PATH': str(Path(sys.executable).parent)},
            )
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn('browser checks failed', result.stdout)
        self.assertIn('Error: first failure', result.stdout)
        self.assertIn('failed.log', result.stdout)
        self.assertNotIn('Error: teardown', result.stdout)
        self.assertNotIn('Luna', result.stdout)


if __name__ == '__main__':
    unittest.main()
