#!/usr/bin/env python3
"""Apply ordered PostgreSQL migrations and deterministically seed the demo machine."""
import os
from pathlib import Path
import psycopg

ROOT = Path(__file__).resolve().parents[1]
url = os.environ.get("DATABASE_URL", "postgresql://prognos:prognos@db:5432/prognos").replace("+psycopg", "")
with psycopg.connect(url, autocommit=True) as connection:
    with connection.cursor() as cursor:
        for migration in sorted((ROOT / "backend" / "migrations").glob("*.sql")):
            cursor.execute(migration.read_text())
        cursor.execute("""INSERT INTO machines (id, name, source_bearing, dataset)
                          VALUES ('synthetic-001', 'Demo Pump P-103', 'Synthetic fixture - not benchmark', 'synthetic')
                          ON CONFLICT (id) DO NOTHING""")
print("migrations and deterministic synthetic seed applied")
