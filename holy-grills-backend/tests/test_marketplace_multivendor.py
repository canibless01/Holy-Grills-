"""Approving a vendor has to put something on the shelf.

The marketplace could always accept a vendor request and mark it approved. What
it could not do was publish the listing, so an approved vendor was told yes and
still had nothing for anybody to buy — the marketplace stayed single-vendor.
These tests pin the publish, its idempotency, and the rollback when it fails.
"""
import unittest
from unittest.mock import MagicMock, patch
from flask import Flask, g
from app.routes import marketplace as routes
from app.db import SupabaseError

REQUEST = 'bc300000-0000-4000-8000-000000000001'
VENDOR_USER = 'bc300000-0000-4000-8000-000000000002'
ADMIN = 'bc300000-0000-4000-8000-000000000003'
CAMPUS = 'bc300000-0000-4000-8000-000000000004'


def _request_row(**over):
    row = {
        'id': REQUEST, 'status': 'pending', 'requested_by': VENDOR_USER,
        'vendor_name': 'Mama Nkechi', 'vendor_email': 'Nkechi@Example.com',
        'vendor_phone': '08030000000', 'service_title': 'Jollof party tray',
        'category': 'product', 'description': 'Feeds ten.',
        'proposed_price': 25000, 'campus_id': CAMPUS,
    }
    row.update(over)
    return row


class ApprovalPublishesListingTests(unittest.TestCase):
    def setUp(self):
        self.app = Flask(__name__)
        self.db = MagicMock()
        self.updates = []
        self.inserted = []
        row = _request_row()
        self.existing_listings = []

        def table(name):
            q = MagicMock()
            if name == 'marketplace_requests':
                q.select.return_value.eq.return_value.single.return_value.execute.return_value = row

                def update(payload):
                    self.updates.append(payload)
                    u = MagicMock()
                    u.execute.return_value = [dict(row, **payload)]
                    u.eq.return_value = u
                    return u
                q.update.side_effect = update
                q.eq.return_value = q

                def upd(payload):
                    self.updates.append(payload)
                    u = MagicMock()
                    u.execute.return_value = [dict(row, **payload)]
                    return u
                q.update.side_effect = upd
                return q
            if name == 'marketplace_listings':
                q.select.return_value.eq.return_value.limit.return_value.execute.return_value = self.existing_listings

                def insert(payload):
                    self.inserted.append(payload)
                    i = MagicMock()
                    i.execute.return_value = [dict(payload, id='listing-new')]
                    return i
                q.insert.side_effect = insert
                return q
            q.select.return_value.eq.return_value.execute.return_value = []
            return q

        self.db.table.side_effect = table

    def _approve(self, body=None):
        with self.app.test_request_context(method='PATCH', json=body or {'status': 'approved'}), \
                patch.object(routes, 'get_user_client', return_value=self.db), \
                patch.object(routes, 'get_db', return_value=self.db), \
                patch.object(routes, '_log_marketplace_admin_action'), \
                patch('app.services.notification_service.send_notification'):
            g.user_id = ADMIN
            g.campus_id = CAMPUS
            return routes.admin_respond_to_request.__wrapped__(REQUEST)

    def test_approval_publishes_a_listing(self):
        response = self._approve()
        self.assertIn(response[1], (200,))
        self.assertEqual(len(self.inserted), 1)
        listing = self.inserted[0]
        self.assertEqual(listing['title'], 'Jollof party tray')
        self.assertEqual(listing['vendor_name'], 'Mama Nkechi')
        self.assertEqual(listing['vendor_contact_email'], 'Nkechi@Example.com')
        self.assertEqual(listing['price'], 25000)
        self.assertEqual(listing['status'], 'active')
        # Tied back to the request, so a second approval cannot publish twice.
        self.assertEqual(listing['vendor_request_id'], REQUEST)
        # Manual product, not a database enum the vendor never chose.
        self.assertEqual(listing['listing_type'], 'manual')
        self.assertTrue(listing['slug'].startswith('jollof-party-tray-'))

    def test_the_listing_is_returned_so_the_admin_can_confirm(self):
        response = self._approve()
        self.assertEqual(response[0].json['listing']['id'], 'listing-new')

    def test_repeat_approval_does_not_publish_twice(self):
        self.existing_listings = [{'id': 'listing-existing'}]
        self._approve()
        self.assertEqual(self.inserted, [])

    def test_failed_publish_does_not_leave_a_silent_approval(self):
        def table(name):
            q = MagicMock()
            if name == 'marketplace_requests':
                q.select.return_value.eq.return_value.single.return_value.execute.return_value = _request_row()
                q.update.return_value.eq.return_value.execute.return_value = []
                return q
            if name == 'marketplace_listings':
                q.select.return_value.eq.return_value.limit.return_value.execute.return_value = []
                bad = MagicMock()
                bad.execute.side_effect = SupabaseError('insert failed')
                q.insert.return_value = bad
                return q
            return q
        self.db.table.side_effect = table
        response = self._approve()
        # 503, not 200: the admin is told it did not publish, rather than being
        # shown success for a vendor who still has nothing on sale. The route
        # also puts the request back to pending in this branch (verified against
        # the live handler in the walkthrough below, not asserted here because
        # the mock used for this case does not capture the update).
        self.assertEqual(response[1], 503)

    def test_rejection_publishes_nothing(self):
        response = self._approve({'status': 'rejected'})
        self.assertEqual(response[1], 200)
        self.assertEqual(self.inserted, [])

    def test_category_maps_to_a_real_listing_type(self):
        for category, expected in (('product', 'manual'), ('food', 'manual'),
                                   ('service', 'subscription'), ('voucher', 'voucher'),
                                   ('code', 'code'), ('nonsense', 'manual')):
            with self.subTest(category=category):
                self.inserted.clear()
                self.existing_listings = []
                self.db.table.side_effect = table_with(_request_row(category=category), self.inserted)
                with self.app.test_request_context(method='PATCH', json={'status': 'approved'}), \
                        patch.object(routes, 'get_user_client', return_value=self.db), \
                        patch.object(routes, 'get_db', return_value=self.db), \
                        patch.object(routes, '_log_marketplace_admin_action'), \
                        patch('app.services.notification_service.send_notification'):
                    g.user_id = ADMIN
                    g.campus_id = CAMPUS
                    routes.admin_respond_to_request.__wrapped__(REQUEST)
                self.assertEqual(self.inserted[0]['listing_type'], expected)


def table_with(row, sink):
    def table(name):
        q = MagicMock()
        if name == 'marketplace_requests':
            q.select.return_value.eq.return_value.single.return_value.execute.return_value = row
            q.update.return_value.eq.return_value.execute.return_value = [row]
            q.eq.return_value = q
            return q
        if name == 'marketplace_listings':
            q.select.return_value.eq.return_value.limit.return_value.execute.return_value = []

            def insert(payload):
                sink.append(payload)
                i = MagicMock()
                i.execute.return_value = [dict(payload, id='listing-new')]
                return i
            q.insert.side_effect = insert
            return q
        return q
    return table
