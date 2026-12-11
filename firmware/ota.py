# Sets the OTA upload password and host from src/secrets.h, so they live in
# one gitignored place. Used by [env:ota] in platformio.ini.
import os
import re

Import("env")  # noqa: F821 (provided by PlatformIO)

secrets_path = os.path.join(env.subst("$PROJECT_SRC_DIR"), "secrets.h")  # noqa: F821
secrets = open(secrets_path).read()


def define(name):
    match = re.search(r'^\s*#define\s+%s\s+"([^"]*)"' % name, secrets, re.M)
    return match.group(1) if match else None


password = define("OTA_PASSWORD")
if not password:
    raise SystemExit("OTA_PASSWORD is not set in src/secrets.h")

env.Replace(UPLOAD_PORT=(define("OTA_HOSTNAME") or "pixiedust") + ".local")  # noqa: F821
env.Append(UPLOAD_FLAGS=["--auth=" + password])  # noqa: F821
