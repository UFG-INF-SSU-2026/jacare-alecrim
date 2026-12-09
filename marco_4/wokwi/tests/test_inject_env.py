import os
import runpy
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, Mock, patch


class InjectEnvTest(unittest.TestCase):
    def _run_script(self, project_dir: Path, build_dir: Path):
        script = Path(__file__).resolve().parents[1] / "scripts" / "inject_env.py"
        env = MagicMock()
        env.__getitem__.side_effect = {"PROJECT_DIR": str(project_dir)}.__getitem__
        env.subst.return_value = str(build_dir)
        runpy.run_path(str(script), init_globals={"env": env, "Import": Mock()})
        return build_dir / "generated" / "mqtt_secrets.h"

    def test_missing_credentials_and_rotation(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {}, clear=True):
            project_dir = Path(tmp) / "project"
            build_dir = Path(tmp) / "build"
            project_dir.mkdir()

            with self.assertRaisesRegex(ValueError, "MQTT_CLIENT_ID"):
                self._run_script(project_dir, build_dir)

            os.environ.update(
                MQTT_CLIENT_ID="id",
                MQTT_USERNAME="user",
                MQTT_PASSWORD='a"b/c',
            )
            header = self._run_script(project_dir, build_dir)
            self.assertIn(r'#define MQTT_PASSWORD "a\"b/c"', header.read_text(encoding="utf-8"))
            self.assertIn('#define TALKBACK_ID ""', header.read_text(encoding="utf-8"))
            self.assertIn('#define TALKBACK_API_KEY ""', header.read_text(encoding="utf-8"))

            os.environ["MQTT_PASSWORD"] = "rotated"
            os.environ["TALKBACK_ID"] = "12345"
            os.environ["TALKBACK_API_KEY"] = "tb-key"
            self._run_script(project_dir, build_dir)
            content = header.read_text(encoding="utf-8")
            self.assertIn('#define MQTT_PASSWORD "rotated"', content)
            self.assertIn('#define TALKBACK_ID "12345"', content)
            self.assertIn('#define TALKBACK_API_KEY "tb-key"', content)
            self.assertNotIn(r'a\"b/c', content)

    def test_dotenv_and_env_override_ignoring_empty(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(
            os.environ,
            {"MQTT_CLIENT_ID": "", "MQTT_PASSWORD": "from_env"},
            clear=True,
        ):
            project_dir = Path(tmp) / "project"
            build_dir = Path(tmp) / "build"
            project_dir.mkdir()
            (project_dir / ".env").write_text(
                'MQTT_CLIENT_ID="from_file"\nMQTT_USERNAME=user_file\nMQTT_PASSWORD=pass_file\n',
                encoding="utf-8",
            )

            header = self._run_script(project_dir, build_dir)
            content = header.read_text(encoding="utf-8")
            self.assertIn('#define MQTT_CLIENT_ID "from_file"', content)
            self.assertIn('#define MQTT_USERNAME "user_file"', content)
            self.assertIn('#define MQTT_PASSWORD "from_env"', content)
