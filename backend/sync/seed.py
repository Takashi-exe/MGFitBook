"""Fixed measurement fields shared by every device and the server.

These IDs MUST match frontend/src/db/seedFields.ts byte for byte. Measurement
sets store field IDs, so a mismatch would orphan values.
"""

from __future__ import annotations

SEED_TIMESTAMP = "2026-01-01T00:00:00.000Z"

SEED_FIELDS: tuple[tuple[str, str, str, int], ...] = (
    # Male
    ("127cd312-2d58-57c8-b73a-814dc1f10922", "neck", "M", 0),
    ("e8b22f6c-7c1b-594b-bcc3-1a65f9aee79a", "shoulder", "M", 1),
    ("60bcf7ce-512f-5b46-a1e5-2524c5d08d2c", "chest", "M", 2),
    ("2dda333e-0d6c-5a45-99e9-b05a8455e9ef", "sleeve length", "M", 3),
    ("673b9596-5698-512f-9903-64f0fa782ee3", "round sleeve", "M", 4),
    ("1608caf6-de43-5786-a2ad-85ab84faed8d", "wrist", "M", 5),
    ("cd978afe-0842-510c-b42a-389482378b4e", "top length", "M", 6),
    ("9fa66c8a-b326-5775-930b-fd70ca05bb3f", "waist", "M", 7),
    ("a9b68a14-17c8-5198-9b4e-752788d8f2ca", "hip", "M", 8),
    ("b38613e0-0750-56f3-9c89-875f465c2e7b", "thigh", "M", 9),
    ("516a0a8c-ccf9-5a04-9c15-bfc1941fa882", "knee", "M", 10),
    ("13bc63d8-6f2a-57e0-9009-687d036e18c1", "trouser length", "M", 11),
    ("3c613e8c-2ec6-5aa1-9398-742f868dc20d", "ankle", "M", 12),
    ("ce9ae951-73af-5174-97a8-aa788729cfdc", "cap", "M", 13),
    # Female
    ("d6120c63-f4fc-5cec-83dd-3b9484ac21cd", "shoulder", "F", 0),
    ("b95e05c8-1a5e-5381-8380-82dab1bfe70f", "bust", "F", 1),
    ("412424b2-1328-5d3c-82ea-20ed775a0f4f", "underbust", "F", 2),
    ("e4202cb6-17a0-527c-af29-9d0e7ae18d0c", "shoulder to bust point", "F", 3),
    ("10a65766-61aa-592a-a5fe-b1e2c730db6c", "nipple to nipple", "F", 4),
    ("b7c45b15-f7e0-5317-9417-b478f14e28f3", "half length", "F", 5),
    ("125e684f-50e6-53f3-b0d5-aa5b749afd3f", "waist", "F", 6),
    ("d57ae193-c9e2-5765-9093-23ae5ffc0960", "hip", "F", 7),
    ("ca2f99d9-3683-5678-8e5e-7db06aa6d4bd", "sleeve length", "F", 8),
    ("e1b82e88-6c15-5b68-a3fd-4da3464fa375", "round arm", "F", 9),
    ("e413601a-0eb4-5f3e-88ab-b5e1b6751dd9", "blouse length", "F", 10),
    ("34feaaba-5701-59c7-83d7-a5ebe4ac4ae5", "skirt length", "F", 11),
    ("e498ee9d-ee18-5f4c-933d-4d9457b50c5e", "gown length", "F", 12),
)
