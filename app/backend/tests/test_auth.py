from conftest import ADMIN_TOTP, Client


def test_health_and_meta(client):
    assert client.get("/health").json()["status"] == "ok"
    m = client.get("/meta").json()
    assert m["name"] == "FasalVerify AI" and m["demo_data"] is True


def test_unauthenticated_is_rejected(client):
    r = client.get("/dashboards")
    assert r.status_code == 401 and r.json()["error"]["code"] == "unauthenticated"
    assert client.get("/auth/session").json() == {"authenticated": False}


def test_wrong_password_and_generic_message(client):
    r = client.post("/auth/login", json={"email": "nobody@x.org", "password": "x"})
    assert r.status_code == 401 and "incorrect" in r.json()["error"]["message"]


def test_mfa_required_for_admin(client):
    r = client.post("/auth/login", json={"email": "admin@fasalverify.demo", "password": "FasalVerify@2026"}).json()
    assert r["mfa_required"] and "challenge" in r
    bad = client.post("/auth/mfa/verify", json={"challenge": r["challenge"], "code": "000000"})
    assert bad.status_code == 401


def test_full_mfa_login_and_session(admin):
    s = admin.get("/auth/session").json()
    assert s["authenticated"] and s["user"]["email"] == "admin@fasalverify.demo"
    assert "users.manage" in s["user"]["permissions"]


def test_csrf_required_for_mutations(server):
    c = Client(server)
    c.login("officer.nagpur@fasalverify.demo")
    r = c.s.patch(server + "/api/v1/me/preferences", json={"theme": "light"})  # no CSRF header
    assert r.status_code == 403 and r.json()["error"]["code"] == "csrf_failed"
    assert c.patch("/me/preferences", json={"theme": "light"}).status_code == 200


def test_lockout_after_repeated_failures(server, admin):
    c = Client(server)
    for i in range(4):
        r = c.post("/auth/login", json={"email": "ml.lead@fasalverify.demo", "password": "wrong"})
        assert r.status_code == 401
    r = c.post("/auth/login", json={"email": "ml.lead@fasalverify.demo", "password": "wrong"})
    assert r.status_code == 423 and r.json()["error"]["code"] == "account_locked"
    r = c.post("/auth/login", json={"email": "ml.lead@fasalverify.demo", "password": "FasalVerify@2026"})
    assert r.status_code == 423  # still locked even with the right password
    uid = [u for u in admin.get("/users?q=ml.lead").json()["items"]][0]["id"]
    assert admin.post(f"/users/{uid}/unlock").status_code == 200
    c.login("ml.lead@fasalverify.demo")


def test_logout_revokes_session(server):
    c = Client(server)
    c.login("auditor@fasalverify.demo")
    assert c.post("/auth/logout").status_code == 200
    assert c.get("/dashboards").status_code == 401


def test_invitation_flow_and_password_policy(admin, server):
    r = admin.post("/users/invite", json={"email": "new.officer@fasalverify.demo", "full_name": "New Officer", "roles": ["district_officer"],
                                          "jurisdictions": [{"level": "district", "code": "MH-NGP"}]})
    assert r.status_code == 201, r.text
    link = r.json()["invitation_link"]
    token = link.split("token=")[1]
    c = Client(server)
    info = c.get(f"/auth/invitations/{token}").json()
    assert info["email"] == "new.officer@fasalverify.demo"
    weak = c.post("/auth/invitations/accept", json={"token": token, "password": "short"})
    assert weak.status_code == 422 and weak.json()["error"]["code"] == "weak_password"
    ok = c.post("/auth/invitations/accept", json={"token": token, "password": "Str0ng!Passw0rd#"})
    assert ok.status_code == 200 and ok.json()["user"]["email"] == "new.officer@fasalverify.demo"
    c.csrf = ok.json()["csrf_token"]
    assert c.post("/auth/invitations/accept", json={"token": token, "password": "Str0ng!Passw0rd#"}).status_code == 400  # single use


def test_no_self_registration_endpoint(client):
    assert client.post("/auth/register", json={}).status_code in (404, 405)


def test_password_reset_dev_link(server):
    c = Client(server)
    r = c.post("/auth/password/forgot", json={"email": "product.owner@fasalverify.demo"}).json()
    assert r["delivery"] == "email_not_configured" and "dev_reset_link" in r
    token = r["dev_reset_link"].split("token=")[1]
    assert c.post("/auth/password/reset", json={"token": token, "password": "N3w!Password-2026"}).status_code == 200
    c.login("product.owner@fasalverify.demo", "N3w!Password-2026")
    # unknown emails get the same response
    r2 = c.post("/auth/password/forgot", json={"email": "ghost@nowhere.org"}).json()
    assert r2["ok"] and "dev_reset_link" not in r2


def test_mfa_enrolment(server):
    c = Client(server)
    c.login("officer.nagpur@fasalverify.demo")
    setup = c.post("/me/mfa/setup").json()
    from app.security import totp_now
    assert c.post("/me/mfa/enable", json={"code": "123456"}).status_code == 400
    assert c.post("/me/mfa/enable", json={"code": totp_now(setup["secret"])}).status_code == 200
    c2 = Client(server)
    c2.login("officer.nagpur@fasalverify.demo", totp_secret=setup["secret"])


def test_login_history(admin):
    items = admin.get("/me/login-history").json()["items"]
    assert any(i["outcome"] == "success" for i in items)


def test_self_signup_assigns_no_role_or_area(server):
    from conftest import Client
    c = Client(server)
    meta = c.get("/meta").json()
    assert meta["allow_signup"] is True
    weak = c.post("/auth/signup", json={"full_name": "Asha Patil", "email": "asha.patil@gmail.com", "password": "short", "accept_terms": True})
    assert weak.status_code == 422
    r = c.post("/auth/signup", json={"full_name": "Asha Patil", "email": "Asha.Patil@gmail.com", "password": "Kharif#Season2026",
                                     "organisation": "Krishi Vigyan Kendra", "accept_terms": True})
    assert r.status_code == 201, r.text
    user = r.json()["user"]
    assert user["email"] == "asha.patil@gmail.com"
    assert user["roles"] == [] and user["jurisdictions"] == []     # nothing is hard-coded at sign-up
    assert user["onboarding_completed"] is True
    c.csrf = c.s.cookies.get("fv_csrf")
    assert c.get("/workspaces").json()["items"] == []               # starts with no workspaces
    assert c.get("/cases?page_size=1").status_code == 403          # no organisation data without a granted role
    assert c.get("/users").status_code == 403                       # no administration
    assert c.get("/audit").status_code == 403
    dup = Client(server).post("/auth/signup", json={"full_name": "X Y", "email": "asha.patil@gmail.com", "password": "Kharif#Season2026", "accept_terms": True})
    assert dup.status_code == 409
    # the new account can sign in again with a personal email
    c2 = Client(server)
    assert c2.post("/auth/login", json={"email": "asha.patil@gmail.com", "password": "Kharif#Season2026"}).status_code == 200


def test_first_account_on_empty_install_becomes_platform_admin(fresh_server):
    from conftest import Client
    c = Client(fresh_server)
    r = c.post("/auth/signup", json={"full_name": "First Person", "email": "first@example.com", "password": "Kharif#Season2026", "accept_terms": True})
    assert r.status_code == 201, r.text
    u = r.json()["user"]
    assert [x["id"] for x in u["roles"]] == ["state_admin"] and u["roles"][0]["name"] == "Platform Administrator"
    assert u["jurisdictions"][0]["name"] == "All areas"
    c2 = Client(fresh_server)
    u2 = c2.post("/auth/signup", json={"full_name": "Second Person", "email": "second@example.com", "password": "Kharif#Season2026", "accept_terms": True}).json()["user"]
    assert u2["roles"] == []
    # an empty installation ships with no geography, seasons, parcels or sample data
    c.csrf = c.s.cookies.get("fv_csrf")
    assert c.get("/reference").json()["seasons"] == []
    assert c.get("/parcels?page_size=1").json()["total"] == 0
    assert c.get("/meta").json()["demo_data"] is False
