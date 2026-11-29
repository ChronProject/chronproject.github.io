"""Send new What's New posts to the Discord webhook once they are live on the site.

A post is a <div class="post" id="..."> in whatsnew.html. On a push, every post id that
was not in the previous version of the page is sent, oldest first. Run by hand with
POST=<id> to send one existing post.
"""
import json
import os
import subprocess
import sys
import time
import urllib.request
from html.parser import HTMLParser
from urllib.parse import urljoin

SITE = 'https://chronproject.github.io/'
PAGE = 'whatsnew.html'
AGENT = 'DiscordBot (https://chronproject.github.io, 1.0)'
BREAK = '\x00'


class Posts(HTMLParser):
    """Collects the posts on the page: id, the day heading above it, and its paragraphs."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.posts = []
        self.day = None
        self.post = None
        self.depth = 0
        self.para = None
        self.links = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        classes = (a.get('class') or '').split()
        if tag == 'h3' and self.post is None:
            self.day = []
        elif tag == 'div':
            if self.post is not None:
                self.depth += 1
            elif 'post' in classes and a.get('id'):
                self.post = {'id': a['id'], 'day': self.heading, 'paragraphs': []}
                self.depth = 1
        elif self.post is None:
            return
        elif tag == 'p':
            self.para = None if 'posted' in classes else []
        elif self.para is None:
            return
        elif tag == 'br':
            self.para.append(BREAK)
        elif tag == 'a':
            self.links.append((len(self.para), urljoin(SITE + PAGE, a.get('href', ''))))
        elif tag in ('b', 'strong'):
            self.para.append('**')
        elif tag in ('i', 'em'):
            self.para.append('*')

    def handle_endtag(self, tag):
        if tag == 'h3' and self.day is not None:
            self.heading = ' '.join(''.join(self.day).split())
            self.day = None
        elif self.post is None:
            return
        elif tag == 'div':
            self.depth -= 1
            if self.depth == 0:
                self.posts.append(self.post)
                self.post = None
        elif self.para is None:
            return
        elif tag == 'p':
            text = ' '.join(''.join(self.para).split()).replace(' ' + BREAK + ' ', '\n')
            text = text.replace(BREAK, '\n').strip()
            if text:
                self.post['paragraphs'].append(text)
            self.para = None
        elif tag == 'a' and self.links:
            start, href = self.links.pop()
            label = ''.join(self.para[start:])
            self.para[start:] = ['[' + label + '](' + href + ')']
        elif tag in ('b', 'strong'):
            self.para.append('**')
        elif tag in ('i', 'em'):
            self.para.append('*')

    def handle_data(self, data):
        if self.day is not None:
            self.day.append(data)
        elif self.para is not None:
            self.para.append(data)

    heading = ''


def posts_in(source):
    parser = Posts()
    parser.feed(source)
    parser.close()
    return parser.posts


def previous_page(before):
    try:
        return subprocess.run(['git', 'show', before + ':' + PAGE],
                              capture_output=True, text=True, encoding='utf-8', check=True).stdout
    except subprocess.CalledProcessError:
        return ''


def wait_until_live(ids, minutes=10):
    deadline = time.time() + minutes * 60
    while True:
        try:
            req = urllib.request.Request(SITE + PAGE + '?t=' + str(int(time.time())),
                                         headers={'User-Agent': AGENT, 'Cache-Control': 'no-cache'})
            live = urllib.request.urlopen(req, timeout=30).read().decode('utf-8', 'replace')
            if all('id="' + i + '"' in live for i in ids):
                return True
        except OSError as e:
            print('waiting for the site:', e)
        if time.time() > deadline:
            return False
        time.sleep(20)


def send(hook, post):
    embed = {
        'author': {'name': 'Chron Project', 'url': SITE},
        'title': post['day'] or "What's New",
        'url': SITE + PAGE + '#' + post['id'],
        'description': '\n\n'.join(post['paragraphs'])[:4000],
        'color': 0x3366CC,
        'footer': {'text': "What's New"},
    }
    body = json.dumps({'embeds': [embed], 'allowed_mentions': {'parse': []}}).encode('utf-8')
    req = urllib.request.Request(hook + '?wait=true', data=body,
                                 headers={'Content-Type': 'application/json', 'User-Agent': AGENT})
    urllib.request.urlopen(req, timeout=30).read()


def main():
    with open(PAGE, encoding='utf-8') as f:
        posts = posts_in(f.read())

    wanted = os.environ.get('POST', '').strip()
    if wanted:
        new = [p for p in posts if p['id'] == wanted]
        if not new:
            sys.exit('No post with id ' + wanted + ' in ' + PAGE)
    else:
        before = os.environ.get('BEFORE', '').strip()
        if not before or set(before) == {'0'}:
            print('No previous commit to compare with; nothing sent.')
            return
        old = {p['id'] for p in posts_in(previous_page(before))}
        new = [p for p in posts if p['id'] not in old]
        new.reverse()

    if not new:
        print('No new posts.')
        return
    if os.environ.get('DRY_RUN'):
        print(json.dumps(new, indent=2, ensure_ascii=False))
        return

    if not wait_until_live([p['id'] for p in new]):
        print('The site still shows the old page; sending anyway.')
    hook = os.environ['DISCORD_WEBHOOK']
    for post in new:
        send(hook, post)
        print('Sent', post['id'])


if __name__ == '__main__':
    main()
