import unittest
from unittest.mock import MagicMock,patch
from flask import Flask,g
from app.messages import MSG
from app.services.team_workspace import metric_status,capture_due,capture_ticks,decorate,TICK_SLOT_KEYS
from app.routes import team_workspace
from app.routes.team_workspace import team_workspace_bp

class TeamMetricTests(unittest.TestCase):
    def test_zero_is_reported_and_zero_target_does_not_divide(self):
        t={'direction':'lower','target':0,'tolerance':1}
        self.assertEqual(metric_status(t,{'actual':0})['status'],'on_track')
        self.assertEqual(metric_status(t,{'actual':1})['status'],'watch')
        self.assertEqual(metric_status(t,{'actual':2})['status'],'below_target')
        self.assertEqual(metric_status(t,{})['status'],'not_reported')
    def test_rate_tolerance_is_in_percentage_points(self):
        t={'direction':'lower','target':5,'tolerance':1}
        self.assertEqual(metric_status(t,{'actual':6})['status'],'watch')
        self.assertEqual(metric_status(t,{'actual':7})['status'],'below_target')
    def test_on_track_is_not_identical_to_target_met(self):
        t={'direction':'higher','target':100,'tolerance':1}
        self.assertEqual(metric_status(t,{'actual':90}),{'status':'on_track','attainment':90,'target_met':False})
        self.assertEqual(metric_status(t,{'actual':80})['status'],'watch')
        self.assertEqual(metric_status(t,{'actual':79})['status'],'below_target')
    def test_decorate_does_not_invent_results(self):
        d=decorate({'entries':[{'targets':[{'id':'t','direction':'higher','target':3}],'results':{}}]})
        self.assertEqual(d['entries'][0]['scores']['t']['status'],'not_reported')

class TeamNoticeTests(unittest.TestCase):
    def test_safe_digest_whitelists_counts(self):
        db=MagicMock();db.rpc.side_effect=[[{'nickname':'Nick','responsibility':'Designer','due_at':'2026-12-03T20:00:00+00:00','kind':'digest','member_id':'m','week_id':'w','week_version':1,'user_id':'u','notice_key':'digest:day','counts':{'members':4,'submitted':2,'approved':1,'signups':3,'revenue':99999,'email':'private'}}],{'duplicate':True}]
        self.assertEqual(capture_due(db),{'queued':0,'duplicates':1,'skipped':0})
        payload=db.rpc.call_args.args[1]
        self.assertNotIn('99999',payload['p_body']);self.assertNotIn('private',payload['p_body'])
        self.assertIn('Nick',payload['p_body']);self.assertIn('expires_at',payload['p_metadata'])
    def test_custom_copy_only_replaces_known_fields(self):
        db=MagicMock();db.rpc.side_effect=[[{'nickname':'Zee','responsibility':'WhatsApp Manager','due_at':'2026-12-03T20:00:00+00:00','kind':'reminder','member_id':'m','week_id':'w','week_version':1,'rule_id':'r','rule_version':1,'user_id':'u','notice_key':'key','title':'Hi {nickname}','body':'{responsibility}: bring {unknown}'}],{'queued':True}]
        self.assertEqual(capture_due(db)['queued'],1)
        payload=db.rpc.call_args.args[1];self.assertEqual(payload['p_title'],'Hi Zee');self.assertIn('{unknown}',payload['p_body'])
    def test_missing_read_is_not_success(self):
        db=MagicMock();db.rpc.return_value=None
        with self.assertRaises(ValueError):capture_due(db)

class TeamRouteTests(unittest.TestCase):
    def setUp(self):
        self.app=Flask(__name__);self.app.register_blueprint(team_workspace_bp,url_prefix='/api/team');self.client=self.app.test_client()
    def test_unauthenticated_cannot_access(self):
        self.assertEqual(self.client.get('/api/team').status_code,401)
    def test_actor_binding_and_request_reference(self):
        from app.routes.team_workspace import mutate
        with self.app.test_request_context('/api/team/member',method='POST',json={'request_id':'20000001-0000-0000-0000-000000000001','p_actor':'foreign','profile_id':'new'}):
            g.user_id='actor';g.user_role='admin';g.campus_id='campus'
            with patch('app.routes.team_workspace.get_db') as getter:
                getter.return_value.rpc.return_value={'saved':True}
                result=mutate.__wrapped__('member');self.assertEqual(result[1],200)
                args=getter.return_value.rpc.call_args.args[1]
                self.assertEqual(args['p_actor'],'actor');self.assertEqual(args['p_scope'],'campus')
    def test_missing_reference_and_deadline_error(self):
        from app.routes.team_workspace import mutate,response
        with self.app.test_request_context('/',method='POST',json={}):
            self.assertEqual(mutate.__wrapped__('save')[1],400)
            self.assertEqual(response({'error':'closed'})[1],409)


class TeamLoginPayloadTests(unittest.TestCase):
    """A fresh login tells the client to open /team, without breaking older checkouts."""

    def setUp(self):
        self.app=Flask(__name__)

    def _login(self,db):
        from app.routes import auth
        body={'email':'team@example.test','password':'Password123!'}
        with self.app.test_request_context('/api/auth/login',method='POST',json=body), \
             patch.object(auth.auth_service,'login',return_value={'user':{'id':'verified-user'},'access_token':'a','refresh_token':'r'}), \
             patch.object(auth,'get_db',return_value=db):
            return auth.login.__wrapped__()

    def test_active_team_member_is_flagged(self):
        db=MagicMock();db.table.return_value.select.return_value.eq.return_value.single.return_value.execute.return_value={'is_active':True,'team_workspace':True}
        response,status=self._login(db)
        self.assertEqual(status,200);self.assertTrue(response.json['team_workspace'])

    def test_ordinary_account_is_not_flagged(self):
        db=MagicMock();db.table.return_value.select.return_value.eq.return_value.single.return_value.execute.return_value={'is_active':True}
        response,status=self._login(db)
        self.assertEqual(status,200);self.assertFalse(response.json['team_workspace'])

    def test_missing_team_column_still_signs_in(self):
        db=MagicMock()
        db.table.return_value.select.return_value.eq.return_value.single.return_value.execute.side_effect=[
            RuntimeError('column profiles.team_workspace does not exist'),{'is_active':True}]
        response,status=self._login(db)
        self.assertEqual(status,200);self.assertEqual(response.json['access_token'],'a');self.assertFalse(response.json['team_workspace'])

    def test_inactive_account_is_still_rejected(self):
        db=MagicMock();db.table.return_value.select.return_value.eq.return_value.single.return_value.execute.side_effect=[
            RuntimeError('column does not exist'),{'is_active':False}]
        response,status=self._login(db)
        self.assertEqual(status,403);self.assertNotIn('access_token',response.json)


class TeamCampusSeedTests(unittest.TestCase):
    """A campus with no team_settings row must not lose its team page."""

    def setUp(self):
        self.app=Flask(__name__);self.app.register_blueprint(team_workspace_bp,url_prefix='/api/team')

    def _snapshot(self,db,scope='00000001-0000-0000-0000-000000000001'):
        from app.routes import team_workspace as routes
        with self.app.test_request_context('/api/team'):
            g.user_id='actor';g.user_role='admin';g.campus_id=scope
            with patch.object(routes,'get_db',return_value=db), patch.object(routes,'resolve_scoped_campus_id',return_value=scope):
                return routes.snapshot.__wrapped__()

    def test_missing_settings_seeds_once_then_reads_again(self):
        db=MagicMock()
        db.rpc.side_effect=[{'error':'campus_required'},{'ok':True},{'campus_id':'c','entries':[]}]
        response,status=self._snapshot(db)
        self.assertEqual(status,200)
        calls=[call.args[0] for call in db.rpc.call_args_list]
        self.assertEqual(calls,['hg_team_workspace','hg_team_seed_campus','hg_team_workspace'])
        self.assertEqual(db.rpc.call_args_list[1].args[1]['p_campus'],'00000001-0000-0000-0000-000000000001')

    def test_seed_failure_still_returns_the_original_error(self):
        db=MagicMock()
        db.rpc.side_effect=[{'error':'campus_required'},RuntimeError('unavailable')]
        response,status=self._snapshot(db)
        self.assertEqual(status,400);self.assertEqual(response.json['code'],'campus_required')

    def test_healthy_read_never_seeds(self):
        db=MagicMock();db.rpc.return_value={'campus_id':'c','entries':[]}
        response,status=self._snapshot(db)
        self.assertEqual(status,200)
        self.assertEqual([call.args[0] for call in db.rpc.call_args_list],['hg_team_workspace'])

    def test_forbidden_member_is_not_retried_as_a_campus_problem(self):
        db=MagicMock();db.rpc.return_value={'error':'forbidden'}
        response,status=self._snapshot(db)
        self.assertEqual(status,403)
        self.assertEqual([call.args[0] for call in db.rpc.call_args_list],['hg_team_workspace'])

    def test_campus_create_seeds_the_team_workspace(self):
        from app.routes import admin
        db=MagicMock();saved=[{'id':'40000001-0000-0000-0000-000000000001','name':'New campus'}]
        with self.app.test_request_context('/api/admin/campuses',method='POST',
                json={'name':'New campus','request_id':'40000001-0000-0000-0000-000000000001'}):
            g.user_id='admin';g.user_role='super_admin';g.campus_id=None
            with patch.object(admin,'get_db',return_value=db), patch.object(admin,'_campus_setup_fields',return_value={}), \
                 patch.object(admin,'_audit'), patch.object(admin,'get_json_object',return_value={'name':'New campus','request_id':'40000001-0000-0000-0000-000000000001'}):
                db.table.return_value.insert.return_value.execute.return_value=saved
                response,status=admin.create_campus.__wrapped__()
        self.assertEqual(status,201)
        db.rpc.assert_called_once_with('hg_team_seed_campus',{'p_campus':'40000001-0000-0000-0000-000000000001'})

    def test_campus_create_survives_a_seed_outage(self):
        from app.routes import admin
        db=MagicMock();saved=[{'id':'40000001-0000-0000-0000-000000000002'}]
        db.rpc.side_effect=RuntimeError('team tables missing')
        with self.app.test_request_context('/api/admin/campuses',method='POST',json={'name':'New campus'}):
            g.user_id='admin';g.user_role='super_admin';g.campus_id=None
            with patch.object(admin,'get_db',return_value=db), patch.object(admin,'_campus_setup_fields',return_value={}), \
                 patch.object(admin,'_audit'), patch.object(admin,'get_json_object',return_value={'name':'New campus','request_id':'40000001-0000-0000-0000-000000000002'}):
                db.table.return_value.insert.return_value.execute.return_value=saved
                response,status=admin.create_campus.__wrapped__()
        self.assertEqual(status,201)

class TeamAccountabilityTests(unittest.TestCase):
    """The escalation notice: raised before the deadline, never a penalty.

    It exists so a missed week is noticed before it is missed. It must never
    change a member's numbers, HP or membership — it only queues a notice — and
    it must never fire twice for the same member on the same day.
    """

    ROW = {'nickname': 'Zee', 'responsibility': 'WhatsApp Manager', 'due_at': '2026-12-03T20:00:00+00:00',
           'kind': 'escalation', 'member_id': 'm', 'week_id': 'w', 'week_version': 2, 'user_id': 'u',
           'notice_key': 'escalation:w:2026-12-03',
           'counts': {'own_targets': 3, 'own_reported': 1, 'own_complete': 1, 'members': 4}}

    def test_escalation_says_what_a_missed_week_costs(self):
        db = MagicMock(); db.rpc.side_effect = [[dict(self.ROW)], {'queued': True}]
        self.assertEqual(capture_due(db)['queued'], 1)
        payload = db.rpc.call_args.args[1]
        self.assertIn('Zee', payload['p_body'])
        self.assertIn('WhatsApp Manager', payload['p_body'])
        self.assertIn('missed week', payload['p_body'])
        self.assertIn('1', payload['p_body'])      # the member's own reported count
        self.assertEqual(payload['p_metadata']['kind'], 'escalation')
        self.assertEqual(db.rpc.call_args.args[0], 'hg_team_queue_notice')

    def test_escalation_copy_ignores_unknown_columns(self):
        row = dict(self.ROW); row['counts'] = {**self.ROW['counts'], 'private_email': 'x@y.z', 'revenue': 999}
        db = MagicMock(); db.rpc.side_effect = [[row], {'queued': True}]
        capture_due(db)
        payload = db.rpc.call_args.args[1]
        self.assertNotIn('x@y.z', payload['p_body'])
        self.assertNotIn('999', payload['p_body'])

    def test_a_duplicate_escalation_is_counted_not_queued(self):
        db = MagicMock(); db.rpc.side_effect = [[dict(self.ROW)], {'duplicate': True}]
        self.assertEqual(capture_due(db), {'queued': 0, 'duplicates': 1, 'skipped': 0})

    def test_an_empty_escalation_list_queues_nothing(self):
        db = MagicMock(); db.rpc.return_value = []
        self.assertEqual(capture_due(db), {'queued': 0, 'duplicates': 0, 'skipped': 0})


class _RouteHarness(unittest.TestCase):
    """Runs the real view bodies against a mocked database.

    `require_auth` is applied at import time, so it cannot be unbound afterwards;
    `__wrapped__` reaches the view body, while the signed-in identity is supplied
    by setting `g.user_id` inside the request context — exactly what the real
    request path does.
    """

    USER = '11111111-1111-4111-8111-111111111111'
    REQUEST = '33333333-3333-4333-8333-333333333333'
    MEMBER = '44444444-4444-4444-8444-444444444444'

    def setUp(self):
        self.app = Flask(__name__)
        self.db = MagicMock()
        patch.stopall()
        self.addCleanup(patch.stopall)
        patch('app.routes.team_workspace.get_db', return_value=self.db).start()
        patch('app.routes.team_workspace.resolve_scoped_campus_id', lambda: 'campus').start()

    @staticmethod
    def unpack(result):
        """The views answer `jsonify(...), status` — normalise that to a pair."""
        body, status = (result if isinstance(result, tuple) else (result, getattr(result, 'status_code', 200)))
        return status, (body.get_json() if hasattr(body, 'get_json') else body)

    def nudge(self, body):
        return self.mutate('nudge', body)

    def mutate(self, action, body):
        with self.app.test_request_context(f'/api/team/{action}', method='POST', json=body):
            g.user_id = self.USER
            return self.unpack(team_workspace.mutate.__wrapped__(action))

    def scoreboard(self, query=''):
        with self.app.test_request_context(f'/api/team/scoreboard{query}'):
            g.user_id = self.USER
            return self.unpack(team_workspace.scoreboard.__wrapped__())

    def stub_member_tables(self, **overrides):
        rows = {'team_memberships': {'campus_id': 'campus', 'responsibility_id': 'r', 'profile_id': self.MEMBER},
                'profiles': {'nickname': 'Ada', 'full_name': 'Ada Obi'},
                'team_responsibilities': {'name': 'Designer'},
                'team_weeks': {'due_at': '2026-12-03T20:00:00+00:00', 'reopened_until': None}}
        rows.update(overrides)

        def table(name):
            chain = MagicMock()
            for method in ('select', 'eq'):
                getattr(chain, method).return_value = chain
            chain.single.return_value = chain
            chain.execute.return_value = rows[name]
            return chain
        self.db.table.side_effect = table


class TeamNudgeTests(_RouteHarness):

    def test_the_nudge_names_the_person_role_and_reviewer(self):
        self.stub_member_tables(); self.db.rpc.return_value = {'queued': True}
        status, _ = self.nudge({'request_id': self.REQUEST, 'member_id': self.MEMBER})
        self.assertEqual(status, 200)
        function, args = self.db.rpc.call_args.args
        self.assertEqual(function, 'hg_team_nudge')
        self.assertEqual(args['p_member'], self.MEMBER)
        self.assertIn('Ada', args['p_body'])
        self.assertIn('Designer', args['p_title'])
        self.assertIn('WAT', args['p_body'])
        self.assertLessEqual(len(args['p_title']), 200)
        self.assertLessEqual(len(args['p_body']), 12000)

    def test_a_nudge_without_a_request_id_is_rejected(self):
        self.stub_member_tables()
        self.assertEqual(self.nudge({'member_id': self.MEMBER})[0], 400)
        self.db.rpc.assert_not_called()

    def test_a_non_uuid_member_never_reaches_the_database(self):
        self.stub_member_tables()
        self.assertEqual(self.nudge({'request_id': self.REQUEST, 'member_id': 'not-a-uuid'})[0], 400)
        self.db.rpc.assert_not_called()

    def test_database_refusals_map_to_their_status_codes(self):
        self.stub_member_tables()
        for code, expected in (('forbidden', 403), ('submitted', 409), ('closed', 409), ('campus_required', 400)):
            self.db.rpc.return_value = {'error': code}
            status, payload = self.nudge({'request_id': self.REQUEST, 'member_id': self.MEMBER})
            self.assertEqual(status, expected, code)
            self.assertEqual(payload['code'], code)

    def test_a_second_nudge_the_same_day_reports_duplicate(self):
        self.stub_member_tables(); self.db.rpc.return_value = {'duplicate': True}
        status, payload = self.nudge({'request_id': self.REQUEST, 'member_id': self.MEMBER})
        self.assertEqual(status, 200)
        self.assertTrue(payload['duplicate'])

    def test_a_nudge_only_ever_calls_the_nudge_function(self):
        """It must never reach the save/submit RPC and change someone's entry."""
        self.stub_member_tables(); self.db.rpc.return_value = {'queued': True}
        self.nudge({'request_id': self.REQUEST, 'member_id': self.MEMBER})
        self.db.rpc.assert_called_once()
        self.assertEqual(self.db.rpc.call_args.args[0], 'hg_team_nudge')

    def test_a_member_with_no_week_still_gets_a_sentence(self):
        self.stub_member_tables(team_weeks={})
        self.db.rpc.return_value = {'queued': True}
        self.assertEqual(self.nudge({'request_id': self.REQUEST, 'member_id': self.MEMBER})[0], 200)
        self.assertIn('this week', self.db.rpc.call_args.args[1]['p_body'])


class TeamScoreboardTests(_RouteHarness):

    def test_the_week_is_passed_through(self):
        self.db.rpc.return_value = {'rows': []}
        self.assertEqual(self.scoreboard('?week=2026-11-30')[0], 200)
        self.assertEqual(self.db.rpc.call_args.args[0], 'hg_team_scoreboard')
        self.assertEqual(self.db.rpc.call_args.args[1]['p_week'], '2026-11-30')

    def test_an_unparseable_week_is_a_400(self):
        self.assertEqual(self.scoreboard('?week=next-week')[0], 400)
        self.db.rpc.assert_not_called()

    def test_no_week_means_the_current_one(self):
        self.db.rpc.return_value = {'rows': []}
        self.assertEqual(self.scoreboard()[0], 200)
        self.assertIsNone(self.db.rpc.call_args.args[1]['p_week'])

    def test_the_scoreboard_is_read_only(self):
        self.db.rpc.return_value = {'rows': []}
        self.scoreboard()
        self.db.rpc.assert_called_once()


class TeamEscalationScheduleTests(_RouteHarness):
    """The reminder the team actually feels: the pre-deadline "still empty" note.

    Admins set when it goes out and whether it goes out at all. It is saved on
    the same settings row, versioned like every other team write, so two admins
    cannot silently overwrite each other.
    """

    def settings(self, body, result=None):
        # The mock keeps the previous return value unless this call sets one.
        self.db.rpc.return_value = result if result is not None else {'saved': True}
        return self.mutate('escalation', {'request_id': self.REQUEST, **body})

    def test_a_valid_schedule_is_saved(self):
        status, body = self.settings({'escalation_minute': 1080, 'escalation_enabled': True, 'version': 3})
        self.assertEqual(status, 200)
        self.assertTrue(body['saved'])
        args = self.db.rpc.call_args.args[1]
        self.assertEqual(args['p_minute'], 1080)
        self.assertTrue(args['p_enabled'])
        self.assertEqual(args['p_version'], 3)

    def test_switching_the_reminder_off_is_saved_as_false(self):
        self.settings({'escalation_minute': 1080, 'escalation_enabled': False, 'version': 3})
        self.assertFalse(self.db.rpc.call_args.args[1]['p_enabled'])

    def test_a_minute_outside_the_day_is_rejected_before_the_database(self):
        for bad in (-1, 1440, 'eight'):
            with self.subTest(bad=bad):
                self.db.rpc.reset_mock()
                self.assertEqual(self.settings({'escalation_minute': bad, 'version': 1})[0], 400)
                self.db.rpc.assert_not_called()

    def test_the_action_requires_a_request_id_like_every_other_write(self):
        self.assertEqual(self.mutate('escalation', {'escalation_minute': 1080, 'version': 1})[0], 400)
        self.db.rpc.assert_not_called()

    def test_a_stale_version_is_a_conflict(self):
        status, body = self.settings({'escalation_minute': 600, 'escalation_enabled': True, 'version': 1},
                                     result={'error': 'stale'})
        self.assertEqual(status, 409)
        self.assertEqual(body['code'], 'stale')

    def test_a_second_admin_cannot_overwrite(self):
        self.assertEqual(self.settings({'escalation_minute': 600, 'escalation_enabled': True, 'version': 2},
                                       result={'error': 'forbidden'})[0], 403)


class TeamCheckinTests(_RouteHarness):
    """One tap per day — the member's own record, and what a reviewer reads.

    The SQL function owns the rules (own week, not the future, week still open,
    own target); these tests pin the route half: what it accepts, what it refuses
    before spending a database round trip, and the shape it passes on.
    """

    HABIT = '55555555-5555-4555-8555-555555555555'

    def checkin(self, **body):
        return self.mutate('checkin', {'request_id': self.REQUEST, 'version': 3, **body})

    def test_ticking_a_day_sends_only_that_day(self):
        self.db.rpc.return_value = {'day': '2026-11-26', 'done': True, 'version': 4}
        status, payload = self.checkin(target_id=self.HABIT, day='2026-11-26', done=True)
        self.assertEqual(status, 200)
        self.assertTrue(payload['done'])
        function, args = self.db.rpc.call_args.args
        self.assertEqual(function, 'hg_team_checkin')
        self.assertEqual(args['p_target'], self.HABIT)
        self.assertEqual(args['p_day'], '2026-11-26')
        self.assertIs(args['p_done'], True)
        self.assertEqual(args['p_version'], 3)

    def test_a_catch_up_tick_carries_its_reason(self):
        # Recording yesterday is allowed inside the makeup window, and the reason
        # is part of the record — that is what a review reads.
        self.db.rpc.return_value = {'done': True, 'late': True, 'version': 6}
        status, payload = self.checkin(target_id=self.HABIT, day='2026-11-25', done=True,
                                       note='  Was at a funeral, posted late.  ')
        self.assertEqual(status, 200)
        self.assertTrue(payload['late'])
        self.assertEqual(self.db.rpc.call_args.args[1]['p_note'], 'Was at a funeral, posted late.')

    def test_a_reason_must_be_text_and_is_capped(self):
        self.db.rpc.return_value = {'done': True}
        self.assertEqual(self.checkin(target_id=self.HABIT, day='2026-11-25', done=True, note=7)[0], 400)
        self.checkin(target_id=self.HABIT, day='2026-11-25', done=True, note='x' * 5000)
        self.assertEqual(len(self.db.rpc.call_args.args[1]['p_note']), 1000)

    def test_a_day_outside_the_catch_up_window_says_so(self):
        for code, expected in (('too_late', 409), ('not_expected', 400)):
            with self.subTest(code=code):
                self.db.rpc.return_value = {'error': code}
                status, payload = self.checkin(target_id=self.HABIT, day='2026-11-25', done=True)
                self.assertEqual(status, expected)
                self.assertEqual(payload['code'], code)

    def test_unticking_is_a_real_write_not_a_delete_of_history(self):
        self.db.rpc.return_value = {'done': False, 'version': 5}
        status, _ = self.checkin(target_id=self.HABIT, day='2026-11-25', done=False)
        self.assertEqual(status, 200)
        self.assertIs(self.db.rpc.call_args.args[1]['p_done'], False)

    def test_only_a_real_boolean_ticks_a_day(self):
        # "false" the string, 1, and an empty box are all ambiguous — refuse them
        # rather than guess, so a mistyped client cannot tick a day by accident.
        for bad in ('true', 1, None, 'yes'):
            with self.subTest(bad=bad):
                self.db.rpc.reset_mock()
                self.assertEqual(self.checkin(target_id=self.HABIT, day='2026-11-26', done=bad)[0], 400)
                self.db.rpc.assert_not_called()

    def test_the_route_parses_the_day_strictly(self):
        for bad in ('26-11-2026', '2026-13-01', '', 'today'):
            with self.subTest(bad=bad):
                self.db.rpc.reset_mock()
                self.assertEqual(self.checkin(target_id=self.HABIT, day=bad, done=True)[0], 400)
                self.db.rpc.assert_not_called()

    def test_a_bad_target_or_version_never_reaches_the_database(self):
        for body in ({'target_id': 'habit', 'day': '2026-11-26'},
                     {'target_id': self.HABIT, 'day': '2026-11-26', 'done': True, 'version': 'three'}):
            with self.subTest(body=body):
                self.db.rpc.reset_mock()
                self.assertEqual(self.checkin(**body)[0], 400)
                self.db.rpc.assert_not_called()

    def test_a_closed_week_is_a_conflict_and_not_a_silent_tick(self):
        for code, expected in (('closed', 409), ('stale', 409), ('submitted', 409), ('forbidden', 403)):
            with self.subTest(code=code):
                self.db.rpc.return_value = {'error': code}
                status, payload = self.checkin(target_id=self.HABIT, day='2026-11-26', done=True)
                self.assertEqual(status, expected)
                self.assertEqual(payload['code'], code)

    def test_a_checkin_needs_a_request_id_like_every_other_write(self):
        self.assertEqual(self.mutate('checkin', {'target_id': self.HABIT, 'day': '2026-11-26', 'done': True})[0], 400)
        self.db.rpc.assert_not_called()


class TeamDayNudgeTests(_RouteHarness):
    """Nudging a single empty day names the day and uses its own receipt key."""

    def nudge_day(self, **body):
        return self.mutate('nudge_day', {'request_id': self.REQUEST, 'member_id': self.MEMBER, **body})

    def test_the_message_names_the_person_the_role_and_the_day(self):
        self.stub_member_tables(); self.db.rpc.return_value = {'queued': True}
        status, _ = self.nudge_day(day='2026-11-24')
        self.assertEqual(status, 200)
        function, args = self.db.rpc.call_args.args
        self.assertEqual(function, 'hg_team_nudge_day')
        self.assertEqual(args['p_day'], '2026-11-24')
        self.assertIn('Ada', args['p_body'])
        self.assertIn('Designer', args['p_title'])
        self.assertIn('Tuesday 24 Nov', args['p_body'])
        self.assertIn('tick it', args['p_body'])
        self.assertLessEqual(len(args['p_title']), 200)
        self.assertLessEqual(len(args['p_body']), 12000)

    def test_a_day_nudge_is_not_the_same_message_as_a_week_nudge(self):
        self.stub_member_tables(); self.db.rpc.return_value = {'queued': True}
        self.nudge_day(day='2026-11-24')
        day_body = self.db.rpc.call_args.args[1]['p_body']
        self.db.rpc.reset_mock()
        self.nudge({'request_id': self.REQUEST, 'member_id': self.MEMBER})
        week_body = self.db.rpc.call_args.args[1]['p_body']
        self.assertNotEqual(day_body, week_body)

    def test_a_nudged_day_is_a_conflict_not_a_second_message(self):
        self.stub_member_tables(); self.db.rpc.return_value = {'error': 'already_done'}
        status, payload = self.nudge_day(day='2026-11-24')
        self.assertEqual(status, 409)
        self.assertEqual(payload['code'], 'already_done')

    def test_a_future_day_is_refused_before_the_database(self):
        from datetime import timedelta
        future = (team_workspace.today_wat() + timedelta(days=1)).isoformat()
        self.stub_member_tables()
        self.assertEqual(self.nudge_day(day=future)[0], 400)
        self.db.rpc.assert_not_called()

    def test_a_week_nudge_without_a_day_still_uses_the_week_route(self):
        # Adding nudge_day must not change the existing action's behaviour.
        self.stub_member_tables(); self.db.rpc.return_value = {'queued': True}
        self.nudge({'request_id': self.REQUEST, 'member_id': self.MEMBER})
        self.assertEqual(self.db.rpc.call_args.args[0], 'hg_team_nudge')


class TeamTickReminderTests(unittest.TestCase):
    """Three chances a day — morning, afternoon, evening — while today is empty.

    The SQL decides *who* still owes a tick and which slot it is; these tests pin
    the copy half: the right words per slot, the target's title (never a number),
    a bounded message, and the same duplicate handling as every other notice.
    """

    ROW = {'member_id': 'm', 'user_id': 'u', 'campus_id': 'c', 'nickname': 'Ada',
           'responsibility': 'WhatsApp Manager', 'week_id': 'w', 'week_version': 2,
           'entry_id': 'e', 'due_at': '2026-12-03T20:00:00+00:00', 'kind': 'tick_reminder',
           'slot': 'morning', 'notice_key': 'tick:w:m:2026-11-28:morning',
           'titles': ['Daily Status posting'],
           'counts': {'still_open': 1, 'expected': 1}}

    def capture(self, slot, **overrides):
        db = MagicMock()
        db.rpc.side_effect = [[{**self.ROW, 'slot': slot, **overrides}], {'queued': True}]
        stats = capture_ticks(db)
        return stats, db.rpc.call_args.args[1]

    def test_each_slot_has_its_own_words(self):
        seen = set()
        for slot in ('morning', 'afternoon', 'evening'):
            stats, payload = self.capture(slot)
            self.assertEqual(stats['queued'], 1)
            self.assertEqual(payload['p_metadata']['slot'], slot)
            self.assertIn('Ada', payload['p_body'])
            self.assertIn('Daily Status posting', payload['p_body'])
            self.assertLessEqual(len(payload['p_title']), 200)
            self.assertLessEqual(len(payload['p_body']), 12000)
            seen.add(payload['p_body'])
        self.assertEqual(len(seen), 3, 'the three reminders must not be the same message')

    def test_the_evening_reminder_states_the_catch_up_rule(self):
        _, payload = self.capture('evening')
        self.assertIn('tomorrow', payload['p_body'])
        self.assertIn('late', payload['p_body'])

    def test_a_reminder_never_carries_the_members_numbers(self):
        _, payload = self.capture('afternoon', counts={'still_open': 1, 'expected': 4})
        self.assertNotIn('expected', payload['p_body'])
        self.assertNotIn('4', payload['p_body'])

    def test_a_missing_title_still_reads_as_a_sentence(self):
        _, payload = self.capture('morning', titles=[])
        self.assertIn('your check-in', payload['p_body'])

    def test_an_unknown_slot_falls_back_instead_of_failing(self):
        stats, payload = self.capture('dawn')
        self.assertEqual(stats['queued'], 1)
        self.assertEqual(payload['p_metadata']['slot'], 'afternoon')

    def test_a_duplicate_slot_is_counted_not_raised(self):
        db = MagicMock()
        db.rpc.side_effect = [[self.ROW], {'duplicate': True}]
        self.assertEqual(capture_ticks(db), {'queued': 0, 'duplicates': 1, 'skipped': 0})

    def test_an_unreadable_queue_is_not_success(self):
        db = MagicMock(); db.rpc.return_value = None
        with self.assertRaises(ValueError): capture_ticks(db)

    def test_nothing_due_is_zero_not_an_error(self):
        db = MagicMock(); db.rpc.return_value = []
        self.assertEqual(capture_ticks(db), {'queued': 0, 'duplicates': 0, 'skipped': 0})


class TeamLateDayCopyTests(unittest.TestCase):
    """A day logged after the fact has to say so, in the member's own words.

    The record must never read as if it arrived on time, and the reviewer must be
    able to read the reason without leaving the row. These tests pin the wording
    the drawer and the review line depend on, so a rename cannot silently blank
    the only explanation anyone sees.
    """

    def test_the_late_drawer_has_every_word_it_needs(self):
        for key in ('FE_TEAM_TICK_LATE_TITLE', 'FE_TEAM_TICK_LATE_HELP',
                    'FE_TEAM_TICK_LATE_PLACEHOLDER', 'FE_TEAM_TICK_LATE_SAVE',
                    'FE_TEAM_TICK_LATE_CANCEL'):
            with self.subTest(key=key):
                value = getattr(MSG, key)
                self.assertIsInstance(value, str)
                self.assertTrue(value.strip())

    def test_the_drawer_names_the_day_it_is_recording(self):
        self.assertIn('{day}', MSG.FE_TEAM_TICK_LATE_TITLE)
        self.assertIn('Record Thu 26 Nov', MSG.FE_TEAM_TICK_LATE_TITLE.format(day='Thu 26 Nov'))

    def test_the_help_line_says_it_is_recorded_late(self):
        # One short line: the point is that it was not on time, not an essay.
        self.assertIn('late', MSG.FE_TEAM_TICK_LATE_HELP.lower())
        self.assertLessEqual(len(MSG.FE_TEAM_TICK_LATE_HELP), 80)

    def test_the_three_slots_are_the_whole_day_and_nothing_more(self):
        self.assertEqual(sorted(TICK_SLOT_KEYS), ['afternoon', 'evening', 'morning'])


class TeamLateDayEtiquetteTests(_RouteHarness):
    """A late day asks two questions, and neither is compulsory.

    The point is not to interrogate anyone: it is that "I told nobody" is an
    answer the team can see. These tests pin the route half — the answers travel
    only when given, a non-boolean is refused, and the reason keeps working
    exactly as before.
    """

    HABIT = '55555555-5555-4555-8555-555555555555'

    def checkin(self, **body):
        return self.mutate('checkin', {'request_id': self.REQUEST, 'version': 3, **body})

    def test_the_answers_travel_when_given(self):
        self.db.rpc.return_value = {'done': True, 'late': True}
        status, _ = self.checkin(target_id=self.HABIT, day='2026-11-25', done=True,
                                 note='clinic', told_teammate=False, told_lead=True)
        self.assertEqual(status, 200)
        args = self.db.rpc.call_args.args[1]
        self.assertIs(args['p_told_teammate'], False)
        self.assertIs(args['p_told_lead'], True)

    def test_unanswered_stays_unanswered(self):
        # Not answering must not be recorded as "no": that would invent an apology
        # nobody gave.
        self.db.rpc.return_value = {'done': True}
        self.checkin(target_id=self.HABIT, day='2026-11-25', done=True, note='clinic')
        args = self.db.rpc.call_args.args[1]
        self.assertIsNone(args['p_told_teammate'])
        self.assertIsNone(args['p_told_lead'])

    def test_only_a_real_boolean_is_an_answer(self):
        for bad in ('yes', 1, 'false'):
            with self.subTest(bad=bad):
                self.db.rpc.reset_mock()
                status, _ = self.checkin(target_id=self.HABIT, day='2026-11-25', done=True, told_teammate=bad)
                self.assertEqual(status, 400)
                self.db.rpc.assert_not_called()

    def test_a_screenshot_is_optional_and_capped(self):
        self.db.rpc.return_value = {'done': True}
        self.checkin(target_id=self.HABIT, day='2026-11-26', done=True, note='posted late')
        self.assertEqual(self.db.rpc.call_args.args[1]['p_evidence'], '')
        self.checkin(target_id=self.HABIT, day='2026-11-26', done=True, evidence='u' * 5000)
        self.assertEqual(len(self.db.rpc.call_args.args[1]['p_evidence']), 2000)
        self.assertEqual(self.checkin(target_id=self.HABIT, day='2026-11-26', done=True, evidence=5)[0], 400)


class TeamCatchUpSettingTests(_RouteHarness):
    """How far back a missed day can be recorded is a team decision, not a constant."""

    def save(self, **body):
        return self.mutate('catch_up', {'request_id': self.REQUEST, 'version': 2, **body})

    def test_the_window_is_saved_through_its_own_function(self):
        self.db.rpc.return_value = {'saved': True, 'catch_up_days': 4}
        status, payload = self.save(catch_up_days=4)
        self.assertEqual(status, 200)
        self.assertTrue(payload['saved'])
        function, args = self.db.rpc.call_args.args
        self.assertEqual(function, 'hg_team_set_catch_up')
        self.assertEqual(args['p_days'], 4)
        self.assertEqual(args['p_version'], 2)

    def test_a_nonsense_window_never_reaches_the_database(self):
        for bad in (7, -1, 'four', None, 2.5):
            with self.subTest(bad=bad):
                self.db.rpc.reset_mock()
                self.assertEqual(self.save(catch_up_days=bad)[0], 400)
                self.db.rpc.assert_not_called()

    def test_a_stale_window_is_a_conflict(self):
        self.db.rpc.return_value = {'error': 'stale'}
        status, payload = self.save(catch_up_days=3)
        self.assertEqual(status, 409)
        self.assertEqual(payload['code'], 'stale')
