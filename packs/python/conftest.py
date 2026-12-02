"""The test home's root conftest: the kit's pytest plugins, in order. src/reporting/plugin.py registers the kit's
markers (the tags among them) and its selection; the fixture chain joins it in the kit's next parts."""

pytest_plugins = ["src.reporting.plugin"]
