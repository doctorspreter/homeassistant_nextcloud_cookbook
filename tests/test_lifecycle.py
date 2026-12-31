"""Exercise real HA config entries, options and HTTP routes in an isolated instance."""
import asyncio
import json
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch

import aiohttp
from homeassistant import bootstrap, loader
from homeassistant.core import HomeAssistant
from homeassistant.config_entries import ConfigEntryState
from homeassistant.setup import async_setup_component


class LifecycleTests(unittest.IsolatedAsyncioTestCase):
    async def check_timer_list(self, hass, client, token):
        """The WebSocket messages the panel sends, against Home Assistant's own timer list."""
        try:
            from homeassistant.components.timer_list import DATA_COMPONENT, InMemoryTimerListEntity
        except ImportError:
            return  # Home Assistant without timer lists: the panel keeps its own timers.
        self.assertTrue(await async_setup_component(hass, 'timer_list', {}))
        entity = InMemoryTimerListEntity()
        entity.entity_id = 'timer_list.kitchen'
        await hass.data[DATA_COMPONENT].async_add_entities([entity])
        async with client.ws_connect('http://127.0.0.1:18124/api/websocket') as ws:
            await ws.receive_json()
            await ws.send_json({'type':'auth', 'access_token':token})
            self.assertEqual((await ws.receive_json())['type'], 'auth_ok')
            await ws.send_json({'id':1, 'type':'timer_list/item/subscribe', 'entity_id':'timer_list.kitchen'})
            self.assertTrue((await ws.receive_json())['success'])
            self.assertEqual((await ws.receive_json())['event'], {'type':'timers', 'timers':[]})
            call = {'type':'call_service', 'domain':'timer_list', 'target':{'entity_id':'timer_list.kitchen'}}
            await ws.send_json({**call, 'id':2, 'service':'create_timer', 'return_response':True,
                                'service_data':{'name':'Soup step 1', 'duration':{'seconds':300}}})
            answers = [await ws.receive_json(), await ws.receive_json()]
            created = next(a['event'] for a in answers if a['type'] == 'event')
            timer_id = next(a['result'] for a in answers if a['type'] == 'result')['response']['timer_list.kitchen']['timer_id']
            self.assertEqual((created['event_type'], created['timer']['timer_id'], created['timer']['status']), ('created', timer_id, 'active'))
            self.assertEqual((created['timer']['name'], created['timer']['created_duration']), ('Soup step 1', 300))
            for number, (service, status) in enumerate((('pause_timer','paused'), ('unpause_timer','active'), ('cancel_timer','cancelled')), 3):
                await ws.send_json({**call, 'id':number, 'service':service, 'service_data':{'timer_id':timer_id}})
                answers = [await ws.receive_json(), await ws.receive_json()]
                self.assertTrue(next(a for a in answers if a['type'] == 'result')['success'])
                self.assertEqual(next(a['event'] for a in answers if a['type'] == 'event')['timer']['status'], status)

    async def test_setup_routes_options_reload_and_restart(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            shutil.copytree(Path(__file__).parents[1] / 'custom_components', root / 'custom_components', ignore=shutil.ignore_patterns('__pycache__'))
            hass = HomeAssistant(tmp)
            loader.async_setup(hass)
            # All data and listeners belong to this temporary HA instance.
            try:
                await bootstrap.async_from_config_dict({
                    'homeassistant': {'latitude': 0, 'longitude': 0, 'elevation': 0, 'unit_system': 'metric', 'time_zone': 'UTC'},
                    'http': {'server_host': '127.0.0.1', 'server_port': 18124},
                    'frontend': {}, 'config': {}, 'api': {},
                }, hass)
                await hass.async_start()
                result = await hass.config_entries.flow.async_init('nc_cookbook', context={'source':'user'}, data={'mode':'local'})
                self.assertEqual(result['type'], 'create_entry', result)
                entry = result['result']
                await hass.async_block_till_done()
                self.assertEqual(entry.state, ConfigEntryState.LOADED)
                self.assertIn('nc-cookbook', hass.data['frontend_panels'])
                user = await hass.auth.async_create_user('Test owner', group_ids=['system-admin'])
                refresh = await hass.auth.async_create_refresh_token(user, client_id="http://test.local/")
                token = hass.auth.async_create_access_token(refresh)
                async with aiohttp.ClientSession() as client:
                    url = 'http://127.0.0.1:18124/api/nc_cookbook/'
                    async with client.get(url+'recipes') as response:
                        self.assertEqual(response.status, 401)
                    headers = {'Authorization': 'Bearer '+token}
                    async with client.post(url+'recipes', headers=headers, json={'name':'Lifecycle recipe','recipeIngredient':['Salt'],'recipeInstructions':['Cook']}) as response:
                        self.assertEqual(response.status, 200)
                        rid = (await response.json())['id']
                    async with client.get(url+'__config__', headers=headers) as response:
                        config = await response.json()
                        self.assertEqual((config['mode'], config['timer_entities']), ('local', []))
                    options = await hass.config_entries.options.async_init(entry.entry_id, data={'mode':'local','timer_entities':['timer_list.kitchen']})
                    self.assertEqual(options['type'], 'create_entry')
                    await hass.async_block_till_done()
                    async with client.get(url+'__config__', headers=headers) as response:
                        self.assertEqual((await response.json())['timer_entities'], ['timer_list.kitchen'])
                    await self.check_timer_list(hass, client, token)
                    self.assertEqual(entry.state, ConfigEntryState.LOADED)
                    async with client.get(url+'recipes/'+rid, headers=headers) as response:
                        self.assertEqual((await response.json())['name'], 'Lifecycle recipe')
                    photo = b'\xff\xd8\xff photo'
                    async with client.post(url+'step-images', data=photo) as response:
                        self.assertEqual(response.status, 401)
                    async with client.post(url+'step-images', headers=headers, data=b'<svg/>') as response:
                        self.assertEqual(response.status, 400)
                    async with client.post(url+'step-images', headers=headers, data=photo) as response:
                        self.assertEqual(response.status, 200)
                        photo_url = url+'step-images/'+(await response.json())['id']
                    async with client.get(photo_url, headers=headers) as response:
                        self.assertEqual((response.content_type, await response.read()), ('image/jpeg', photo))
                    async with client.get(photo_url) as response:
                        self.assertEqual(response.status, 401)
                    async with client.get(url+'step-images/not-a-photo', headers=headers) as response:
                        self.assertEqual(response.status, 404)
                    async with client.get(url+'settings', headers=headers) as response:
                        self.assertEqual(response.status, 404)
                    # Exercise the actual HA options manager including progress.
                    switch = await hass.config_entries.options.async_init(entry.entry_id, data={'mode':'nextcloud'})
                    self.assertEqual(switch['step_id'], 'nextcloud')
                    with patch('custom_components.nc_cookbook.config_flow.NextcloudBackend.validate', return_value=None):
                        switch = await hass.config_entries.options.async_configure(switch['flow_id'], {'url':'https://cloud.example','username':'test','password':'secret'})
                    await hass.async_block_till_done()
                    self.assertEqual(entry.state, ConfigEntryState.LOADED)
                    async with client.get(photo_url, headers=headers) as response:
                        self.assertEqual(response.status, 404, 'step photos exist only in local mode')
                    switch = await hass.config_entries.options.async_init(entry.entry_id, data={'mode':'local'})
                    self.assertEqual(switch['step_id'], 'transfer')
                    with patch('custom_components.nc_cookbook.backend.LocalBackend.import_nextcloud', return_value=0):
                        switch = await hass.config_entries.options.async_configure(switch['flow_id'], {'transfer':True})
                        self.assertEqual(switch['type'], 'progress')
                        await hass.async_block_till_done()
                        switch = await hass.config_entries.options.async_configure(switch['flow_id'])
                        self.assertEqual(switch['type'], 'create_entry')
                    await hass.async_block_till_done()
                    self.assertEqual(entry.options['mode'], 'local')
                    self.assertTrue(await hass.config_entries.async_unload(entry.entry_id))
                    async with client.get(url+'recipes', headers=headers) as response:
                        self.assertEqual(response.status, 503)
                    self.assertTrue(await hass.config_entries.async_setup(entry.entry_id))
                    async with client.get(url+'recipes', headers=headers) as response:
                        self.assertEqual(len(await response.json()), 1)
            finally:
                await hass.async_stop()
