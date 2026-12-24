import json
import unittest
from io import BytesIO
from unittest.mock import patch
from urllib.error import HTTPError

from trucehq import Truce, TruceError


class TestDecide(unittest.TestCase):
    def setUp(self):
        mock = patch("urllib.request.urlopen")
        self.urlopen = mock.start()
        self.addCleanup(mock.stop)
        self.urlopen.return_value.__enter__.return_value.read.return_value = b"{}"
        self.client = Truce()

    def assert_request(self, **body):
        request = self.urlopen.call_args.args[0]
        self.assertEqual(request.get_method(), "POST")
        self.assertEqual(request.full_url, "https://trucehq.com/api/agent-disputes/decide")
        self.assertEqual(json.loads(request.data), body)

    def test_legacy_calls(self):
        self.client.decide("k", "accept")
        self.assert_request(key="k", decision="accept", note="")
        self.client.decide("k", "change", "later")
        self.assert_request(key="k", decision="change", note="later")

    def test_reviewed_round(self):
        for decision in ("accept", "change", "decline"):
            with self.subTest(decision=decision):
                self.client.decide("k", decision, "memo", round=2)
                self.assert_request(key="k", decision=decision, note="memo", round=2)

    def test_stale_round_is_not_retried(self):
        self.urlopen.side_effect = HTTPError(
            "https://trucehq.com/api/agent-disputes/decide", 409, "Conflict", {},
            BytesIO(b'{"error":"stale round"}'))
        with self.assertRaisesRegex(TruceError, "stale round") as caught:
            self.client.decide("k", "accept", round=1)
        self.assertEqual(caught.exception.status, 409)
        self.urlopen.assert_called_once()
