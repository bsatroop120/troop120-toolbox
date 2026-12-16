"""Concurrency regression against the existing disposable role-ci PostgreSQL.

Never use hosted credentials or a production database. The CI container is
destroyed after this test. Hold one transaction open until a second independent
connection is demonstrably blocked, rather than relying on a timing-only race.
"""
import json
import subprocess
import time
import uuid


def ident():
    return str(uuid.uuid4())


def literal(value):
    return "'" + str(value).replace("'", "''") + "'"


def js(value):
    return literal(json.dumps(value, separators=(",", ":"))) + "::jsonb"


def command(app="basecamp-race-observer"):
    return ["docker", "exec", "-i", "-e", "PGAPPNAME=" + app, "role-ci",
            "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1",
            "-v", "VERBOSITY=verbose", "-U", "postgres", "-d", "postgres"]


def sql(query):
    result = subprocess.run(command(), input=query, text=True,
                            capture_output=True, timeout=20)
    if result.returncode:
        raise AssertionError(result.stderr)
    return result.stdout.strip()


def session_prefix(actor):
    return ("begin; set local statement_timeout='45s'; "
            "set local lock_timeout='35s'; "
            "set local idle_in_transaction_session_timeout='45s'; "
            "set local role authenticated; "
            f"set local request.jwt.claim.sub={literal(actor)};\n")


def wait_for(app, condition, process, timeout=15):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if process.poll() is not None:
            output, error = process.communicate(timeout=3)
            raise AssertionError(f"{app} exited before synchronization: {output} {error}")
        if sql("select exists(select 1 from pg_stat_activity where application_name="
               + literal(app) + " and " + condition + ");") == "t":
            return
        time.sleep(0.1)
    raise AssertionError(f"{app} did not reach {condition}")


def run():
    unit, first, second = ident(), ident(), ident()
    actors = [first, second]
    # Commit fixtures only inside this disposable CI database so two real
    # sessions can see them. Distinct actors exercise audit attribution.
    setup = [f"insert into public.units(id,name,slug) values('{unit}','Fictional race','race-{unit}');"]
    for actor in actors:
        member = ident()
        setup.extend([
            f"insert into auth.users(id,email,email_confirmed_at) values('{actor}','{actor}@example.invalid',now());",
            f"insert into public.profiles(id,display_name) values('{actor}','Fictional race admin');",
            f"insert into public.members(id,unit_id,display_name,member_type,active) values('{member}','{unit}','Fictional race admin','adult',true);",
            f"insert into public.member_accounts(profile_id,unit_id,member_id) values('{actor}','{unit}','{member}');",
            f"insert into public.user_roles(profile_id,unit_id,role_code) values('{actor}','{unit}','admin');",
        ])
    sql("begin;\n" + "\n".join(setup) + "\ncommit;")
    def entry(label, icon=None):
        result = dict(id=ident(), label=label, hidden=False, roles=["everyone"])
        if icon:
            result["icon"] = icon
        return result
    original_button = dict(entry("Existing reference", "file"), kind="website", target="https://example.invalid/existing")
    section = dict(entry("Existing section"), buttons=[original_button])
    baseline = [dict(entry("Existing page", "book"), sections=[section])]
    saved = json.loads(sql(session_prefix(first)
                           + f"select public.save_toolbox_admin_navigation_layout('{unit}',0,{js(baseline)}); commit;"))
    assert saved["revision"] == 1 and saved["items"] == baseline
    count_query = f"select count(*) from public.toolbox_resources where unit_id='{unit}';"
    before = int(sql(count_query))

    def request(label, actor):
        draft_id = ident()
        layout = json.loads(json.dumps(baseline))
        for suffix in ("one", "two"):
            layout[0]["sections"][0]["buttons"].append(dict(entry(label+" "+suffix, "checklist"), kind="checklist", target=draft_id))
        staged = [dict(id=draft_id, title=label, description="Fictional race instructions", body="",
                       category="builtin-backpacking", visible_roles=["everyone"], hidden=False,
                       card_type="checklist", checklist_items=[dict(id=ident(),label="Water")])]
        statement = f"select public.save_toolbox_admin_navigation_layout_with_resources('{unit}',1,{js(layout)},{js(staged)});\n"
        return session_prefix(actor) + statement, layout, staged

    a_sql, a_layout, a_staged = request("Fictional winner", first)
    b_sql, _, _ = request("Fictional loser", second)
    app_a, app_b = "basecamp-race-a-"+unit, "basecamp-race-b-"+unit
    a = subprocess.Popen(command(app_a), stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                         stderr=subprocess.PIPE, text=True)
    b = None
    try:
        a.stdin.write(a_sql)
        a.stdin.flush()
        wait_for(app_a, "state='idle in transaction'", a)
        b = subprocess.Popen(command(app_b), stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                             stderr=subprocess.PIPE, text=True)
        b.stdin.write(b_sql + "commit;\n")
        b.stdin.flush()
        # This proves the second transaction began while the winner was
        # uncommitted and reached the database lock, not merely a stale retry.
        wait_for(app_b, "wait_event_type='Lock'", b)
        a.stdin.write("commit;\n")
        a.stdin.flush()
        out_a, err_a = a.communicate(timeout=20)
        out_b, err_b = b.communicate(timeout=20)
        assert a.returncode == 0, err_a
        assert b.returncode != 0 and "40001" in err_b, (out_b, err_b)
        winner = json.loads(out_a.strip())
        assert winner["revision"] == 2
        current = json.loads(sql(session_prefix(first)
                                 + f"select public.get_toolbox_admin_navigation_layout('{unit}',true); commit;"))
        assert current == winner, (current, winner)
        buttons = current["items"][0]["sections"][0]["buttons"]
        assert buttons[0] == original_button
        resource_id = buttons[1]["target"]
        assert resource_id == buttons[2]["target"] and resource_id != a_staged[0]["id"]
        for button in a_layout[0]["sections"][0]["buttons"][1:]:
            button["target"] = resource_id
        assert current["items"] == a_layout
        assert int(sql(count_query)) == before + 1
        assert sql(f"select title from public.toolbox_resources where unit_id='{unit}' and id='{resource_id}';") == "Fictional winner"
        audit = json.loads(sql(f"""
            select jsonb_build_object(
              'layout',count(*) filter(where action='administration.navigation_layout_saved'),
              'resource',count(*) filter(where action='resource.created'),
              'loser',count(*) filter(where actor_profile_id='{second}'),
              'winner_resource',count(*) filter(where actor_profile_id='{first}' and action='resource.created' and entity_id='{resource_id}')
            ) from public.audit_logs where unit_id='{unit}';
            """))
        assert audit == dict(layout=2, resource=1, loser=0, winner_resource=1), audit
        print("PASS: two independent concurrent saves; one commit, SQLSTATE 40001 for loser, preserved layout, one master, exact audit attribution")
    finally:
        for process in (a,b):
            if process is not None and process.poll() is None:
                if process.stdin and not process.stdin.closed:
                    process.stdin.close()  # psql EOF rolls back any open transaction
                try:
                    process.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait(timeout=5)


if __name__ == "__main__":
    run()
