"""The second net after an interrupted run: what the undo journal cannot know — data made on a machine whose journal is
gone, a CI job whose state/ is not kept (src/setup/undo_journal.py puts back the rest, with nothing listed here). One
entry per entity type, run before and after every run (`npm run data:sweep` alone), naming in a comment the
`disposable_…` fixture it backs up when that fixture registers no cleanup.undo. A leftover is recognised by the AQA
marker the generators put in front of its name, so nothing else is ever touched. Empty is fine."""

from src.setup.sweep import Sweep

# from src.setup.sweep import time_in_marker — for an entry whose AQA name carries its time

SWEEPS: list[Sweep] = [
    # disposable_item
    # Sweep(
    #     label="Item",
    #     platform="crm",  # the app whose API lists and deletes it
    #     list_path="items",
    #     is_leftover=lambda item: str(item.get("name", "")).startswith("AQA "),
    #     delete_path=lambda item: f"items/{item['id']}",
    #     describe=lambda item: str(item["name"]),
    #     created_at=lambda item: time_in_marker(item["name"]),  # kept while a parallel run may use it
    # ),
]
