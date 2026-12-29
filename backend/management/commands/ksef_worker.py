from time import sleep

from django.core.management.base import BaseCommand
from django.db import close_old_connections

from backend.ksef_sync import process_ksef


class Command(BaseCommand):
    help = "Synchronizuj aktywne połączenia KSeF."

    def handle(self, *args, **kwargs):
        while True:
            close_old_connections()
            if not process_ksef():
                sleep(5)
