const BACKEND_URL = 'http://localhost:3001'; // Base URL
let selectedServerId = null;
let selectedChannelId = null;
let servers = []; // Store servers globally to access channel data
let socket;

document.addEventListener('DOMContentLoaded', async () => {
  const token = localStorage.getItem('authToken');
  if (!token) {
    console.warn('No token found, redirecting to login...');
    window.location.href = 'login.html';
    return;
  }

  // Fetch and store user profile
  await fetchUserProfile(token);

  const user = JSON.parse(localStorage.getItem('user') || '{}');
  updateUserDisplay(user);

  await fetchServers();

  const createForm = document.getElementById('create-server-form');
  if (createForm) {
    createForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      await createServer();
    });
  }

  // Initialize WebSocket
  socket = io('http://localhost:3001', {
    auth: { token }
  });

  socket.on('connect', () => {
    console.log('Connected to WebSocket');
  });

  socket.on('new-message', (message) => {
    if (message.channel && message.channel.toString() === selectedChannelId) {
      displayMessage(message);
    }
  });

  socket.on('message-edited', (data) => {
    if (selectedChannelId) {
      const message = document.getElementById(`message-${data._id}`);
      if (message) {
        message.querySelector('.content').textContent = data.content;
        const timestamp = message.querySelector('.timestamp');
        if (data.edited && !timestamp.textContent.includes('(edited)')) {
          timestamp.textContent += ' (edited)';
        }
      }
    }
  });

  socket.on('message-deleted', (data) => {
    if (selectedChannelId) {
      const message = document.getElementById(`message-${data._id}`);
      if (message) message.remove();
    }
  });

  socket.on('user-typing', (data) => {
    if (data.channelId === selectedChannelId) {
      showTypingIndicator(data.username);
    }
  });

  socket.on('user-stopped-typing', (data) => {
    if (data.channelId === selectedChannelId) {
      hideTypingIndicator();
    }
  });

  socket.on('friend-request-received', (data) => {
    console.log('New friend request received:', data); // Debug log
    const requestsList = document.getElementById('friend-requests');
    if (requestsList) {
      const item = document.createElement('div');
      item.className = 'request-item';
      item.innerHTML = `
        <img class="avatar" src="${data.request.from.avatar}" onerror="this.src='https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcTy1xykawc-SvbMIj-suZjw2OUmj8mGFvFPrA&s';">
        <span>${data.request.from.username}</span>
        <span class="status offline"></span>
        <button class="action-btn" onclick="acceptFriendRequest('${data.request._id}')">Accept</button>
        <button class="action-btn" style="background-color: #f04747;" onclick="declineFriendRequest('${data.request._id}')">Decline</button>
      `;
      requestsList.prepend(item); // Add new request at the top
    }
  });

  // Blocking and unblocking functionality
  window.blockUser = async (userId) => {
    const token = localStorage.getItem('authToken');
    try {
      const response = await axios.post(`${BACKEND_URL}/api/users/${userId}/block`, {}, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (response.data.success) {
        alert('User blocked successfully');
        await fetchFriends(); // Refresh friends list
        await fetchBlockedUsers(); // Refresh blocked users list
      }
    } catch (error) {
      console.error('Block user failed', error.response?.data || error.message);
      alert(error.response?.data?.error || 'Failed to block user');
    }
  };

window.unblockUser = async (userId) => {
  const token = localStorage.getItem('authToken');
  try {
    const response = await axios.delete(`${BACKEND_URL}/api/users/${userId}/block`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (response.data.success) {
      alert('User unblocked successfully');
      await fetchBlockedUsers(); // Refresh blocked users list
      await fetchFriends(); // Refresh friends list to show restored friend
    }
  } catch (error) {
    console.error('Unblock user failed', error.response?.data || error.message);
    alert(error.response?.data?.error || 'Failed to unblock user');
  }
};

  async function fetchBlockedUsers() {
    const token = localStorage.getItem('authToken');
    try {
      const response = await axios.get(`${BACKEND_URL}/api/users/me/blocked`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (response.data.success) {
        const blockedList = document.getElementById('blocked-users-list');
        if (blockedList) {
          blockedList.innerHTML = ''; // Clear current list
          response.data.blockedUsers.forEach(user => {
            const item = document.createElement('div');
            item.className = 'blocked-user-item';
            item.innerHTML = `
              <span>${user.username}</span>
              <button class="action-btn" onclick="unblockUser('${user.id}')">Unblock</button>
            `;
            blockedList.appendChild(item);
          });
        }
      }
    } catch (error) {
      console.error('Fetch blocked users failed', error.response?.data || error.message);
    }
  }
  document.getElementById('friends-list').addEventListener('click', (e) => {
    const blockBtn = e.target.closest('.action-btn.danger');
    const removeBtn = e.target.closest('.action-btn:not(.danger)');
    if (blockBtn) {
      const userId = blockBtn.getAttribute('data-user-id');
      if (userId) blockUser(userId);
    } else if (removeBtn) {
      const userId = removeBtn.getAttribute('data-user-id');
      if (userId) removeFriend(userId);
    }
  });

  // Initial fetch on load
  await fetchBlockedUsers();

  // Add event listeners for block buttons
  document.querySelectorAll('.block-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const userId = btn.getAttribute('data-user-id');
      if (userId) {
        blockUser(userId);
      }
    });
  });



  const messageInput = document.getElementById('message-input');
  if (messageInput) {
    messageInput.addEventListener('input', () => {
      if (selectedChannelId) {
        socket.emit('typing-start', { channelId: selectedChannelId });
      }
      updateSendButtonState();
    });

    messageInput.addEventListener('blur', () => {
      if (selectedChannelId) {
        socket.emit('typing-stop', { channelId: selectedChannelId });
      }
    });
  }

  const sendButton = document.getElementById('send-button');
  if (sendButton) {
    sendButton.addEventListener('click', sendMessage);
  }

  if (messageInput) {
    messageInput.addEventListener('keypress', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
      }
    });
  }

  await fetchFriends();
  await fetchFriendRequests();
  
  const addFriendBtn = document.getElementById('add-friend-btn');
  if (addFriendBtn) {
    addFriendBtn.addEventListener('click', () => {
      document.getElementById('add-friend-modal').style.display = 'flex';
      document.getElementById('friend-error').style.display = 'none'; // Clear error on open
      document.getElementById('friend-id-input').value = ''; // Clear input on open
    });
  }

  // Add event listener for the Send Friend Request button
  const sendFriendRequestBtn = document.getElementById('send-friend-request-btn');
  if (sendFriendRequestBtn) {
    sendFriendRequestBtn.addEventListener('click', (e) => {
      e.preventDefault(); // Prevent any default form submission behavior
      sendFriendRequest();
    });
  }

  // Initial call to update send button state
  updateSendButtonState();

  window.removeFriend = async (userId) => {
  const token = localStorage.getItem('authToken');
  try {
    // Assuming a DELETE /api/users/me/friends/:userId endpoint
    const response = await axios.delete(`${BACKEND_URL}/api/users/me/friends/${userId}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (response.data.success) {
      alert('Friend removed successfully');
      await fetchFriends(); // Refresh friends list
    }
  } catch (error) {
    console.error('Remove friend failed', error.response?.data || error.message);
    alert(error.response?.data?.error || 'Failed to remove friend');
  }
};
});

// Define updateSendButtonState function (moved to global scope)
function updateSendButtonState() {
  const sendButton = document.getElementById('send-button');
  const content = document.getElementById('message-input')?.value.trim() || '';
  if (sendButton) {
    sendButton.disabled = !selectedChannelId || !content;
  }
}

updateSendButtonState(); // Initial call

async function fetchServers() {
  const token = localStorage.getItem('authToken');
  try {
    const response = await axios.get(`${BACKEND_URL}/api/servers`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (response.data.success) {
      servers = response.data.servers;
      const serversDiv = document.getElementById('server-sidebar');
      if (serversDiv) {
        displayServers(servers);
      }
    }
  } catch (error) {
    console.error('Fetch servers failed', error);
    if (error.response?.status === 401) {
      localStorage.clear();
      window.location.href = 'login.html';
    } else {
      alert(error.response?.data?.error || 'Failed to fetch servers');
    }
  }
}

function displayServers(servers) {
  const serversDiv = document.getElementById('server-sidebar');
  serversDiv.innerHTML = '';

  servers.forEach(server => {
    const icon = document.createElement('div');
    icon.classList.add('server-icon');
    icon.innerText = server.name[0].toUpperCase();
    icon.title = server.name;
    icon.onclick = () => selectServer(server);

    // Right-click context menu
    icon.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      showServerContextMenu(e, server._id);
    });

    serversDiv.appendChild(icon);
  });

  const addButton = document.createElement('div');
  addButton.id = 'add-server';
  addButton.innerText = '+';
  addButton.onclick = showAddServerOptions;
  serversDiv.appendChild(addButton);
}

function showAddServerOptions() {
  const isCreate = window.confirm('Click OK to create a server, Cancel to join via invite');
  if (isCreate) {
    document.getElementById('create-server-modal').style.display = 'flex';
  } else {
    document.getElementById('join-invite-modal').style.display = 'flex';
  }
}

async function selectServer(server) {
  selectedServerId = server._id;
  selectedChannelId = null; // Reset channel when switching servers
  document.getElementById('channel-header').textContent = server.name;
  document.querySelectorAll('.server-icon').forEach(icon => icon.classList.remove('active'));
  event.target.classList.add('active');

  await fetchChannels();
  const messagesDiv = document.getElementById('messages');
  if (messagesDiv) {
    messagesDiv.innerHTML = '<div>Select a channel to start chatting...</div>'; // Clear previous messages
  }
  if (servers.find(s => s._id === selectedServerId)?.channels.length > 0) {
    loadChat(servers.find(s => s._id === selectedServerId).channels[0]);
  } else {
    document.getElementById('channels-list').innerHTML = '<p>No channels available.</p>';
  }
}

async function fetchChannels() {
  const token = localStorage.getItem('authToken');
  try {
    const response = await axios.get(`${BACKEND_URL}/api/servers/${selectedServerId}/channels`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (response.data.success) {
      const server = servers.find(s => s._id === selectedServerId);
      server.channels = response.data.channels;
      displayChannels(response.data.channels);
    }
  } catch (error) {
    console.error('Fetch channels failed', error);
    alert(error.response?.data?.error || 'Failed to fetch channels');
  }
}

function displayChannels(channels) {
  const channelsList = document.getElementById('channels-list');
  channelsList.innerHTML = '';

  // Define default categories with #general and General Voice as first channels
  const categories = {
    textChannels: { name: 'Text Channels', channels: [] },
    voiceChannels: { name: 'Audio Channels', channels: [] },
    categorized: {} // For existing categories
  };

  // Find or set #general and General Voice as the first channels
  let generalChannel = channels.find(c => c.name === 'general' && c.type === 'text');
  let generalVoiceChannel = channels.find(c => c.name === 'General Voice' && c.type === 'voice');

  if (generalChannel) categories.textChannels.channels.push(generalChannel);
  if (generalVoiceChannel) categories.voiceChannels.channels.push(generalVoiceChannel);

  // Sort remaining channels by type and exclude defaults
  channels.forEach(channel => {
    if (channel.type === 'category') {
      categories.categorized[channel._id] = { name: channel.name, channels: [] };
    } else if (channel.category) {
      categories.categorized[channel.category]?.channels.push(channel);
    } else {
      if (channel.type === 'text' && channel.name !== 'general') {
        categories.textChannels.channels.push(channel);
      } else if (channel.type === 'voice' && channel.name !== 'General Voice') {
        categories.voiceChannels.channels.push(channel);
      }
    }
  });

  // Sort non-default channels by creation order (using _id)
  Object.values(categories).forEach(category => {
    if (Array.isArray(category.channels)) {
      category.channels.sort((a, b) => a._id.localeCompare(b._id));
    }
  });

  // Display categories
  const categoryOrder = ['textChannels', 'voiceChannels', ...Object.keys(categories.categorized)];
  categoryOrder.forEach(categoryId => {
    const category = categories[categoryId];
    if (category && (category.channels.length > 0 || categoryId in categories.categorized)) {
      const categoryDiv = document.createElement('div');
      categoryDiv.classList.add('channel-category');
      categoryDiv.innerHTML = `<h3>${category.name}</h3>`;
      const channelItems = document.createElement('div');
      category.channels.forEach(channel => {
        const item = document.createElement('div');
        item.classList.add('channel-item');
        const icon = channel.type === 'text' ? '#' : (channel.type === 'voice' ? '🔊' : '');
        item.innerHTML = `<span class="channel-icon">${icon}</span> ${channel.name} <span class="channel-topic">(${channel.topic || 'No topic'})</span>`;
        item.onclick = () => {
          if (channel.type === 'text') loadChat(channel);
          // Voice channel is UI-only, no action for now
        };
        // Right-click context menu for channel
        item.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          console.log('Right-clicked channel:', channel.name); // Debug log
          showChannelContextMenu(e, channel);
        });
        channelItems.appendChild(item);
      });
      // Add plus icon for creating new channel
      const createBtn = document.createElement('button');
      createBtn.textContent = '+';
      createBtn.className = 'channel-create-btn';
      createBtn.style.marginLeft = '5px';
      createBtn.style.display = 'inline-block';
      createBtn.style.verticalAlign = 'middle';
      createBtn.onclick = (e) => {
        e.stopPropagation();
        console.log('Create channel button clicked'); // Debug log
        showCreateChannelModal();
      };
      channelItems.appendChild(createBtn);
      categoryDiv.appendChild(channelItems);
      channelsList.appendChild(categoryDiv);
    }
  });
}

async function loadChat(channel) {
  if (channel.type !== 'text') return; // Only load chat for text channels
  selectedChannelId = channel._id;
  document.getElementById('channel-topic').textContent = channel.topic || '';
  document.querySelectorAll('.channel-item').forEach(item => item.classList.remove('active'));
  document.querySelectorAll(`.channel-item`).forEach(item => {
    if (item.textContent.includes(channel.name)) item.classList.add('active');
  });

  const messagesDiv = document.getElementById('messages');
  messagesDiv.innerHTML = '<div>Loading messages...</div>';

  try {
    const response = await axios.get(`${BACKEND_URL}/api/servers/${selectedServerId}/channels/${channel._id}/messages?limit=50`, {
      headers: { Authorization: `Bearer ${localStorage.getItem('authToken')}` }
    });
    messagesDiv.innerHTML = '';
    response.data.messages.forEach(displayMessage);
    socket.emit('join-channel', channel._id);
  } catch (error) {
    console.error('Fetch messages failed', error);
    messagesDiv.innerHTML = '<div>Failed to load messages.</div>';
  }
}

function displayMessage(message) {
  const messagesDiv = document.getElementById('messages');
  const messageDiv = document.createElement('div');
  messageDiv.id = `message-${message._id}`;
  messageDiv.className = 'message';
  messageDiv.innerHTML = `
    <span class="author" data-user-id="${message.author._id}">${message.author.username}</span>
    <span class="timestamp">${new Date(message.createdAt).toLocaleTimeString()}</span>
    <div class="content">${message.content}</div>
    ${message.attachments?.length > 0 ? `<div class="attachments">${message.attachments.map(a => `<a href="${a.url}" target="_blank">${a.filename}</a>`).join(', ')}</div>` : ''}
  `;
  // Right-click context menu for message
  messageDiv.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    console.log('Right-clicked message:', message._id); // Debug log
    showMessageContextMenu(e, message);
  });
  messagesDiv.appendChild(messageDiv);
  messagesDiv.scrollTop = messagesDiv.scrollHeight;
}

async function createServer() {
  const token = localStorage.getItem('authToken');
  const nameInput = document.getElementById('server-name');
  const descriptionInput = document.getElementById('server-desc');
  const name = nameInput.value.trim();
  const description = descriptionInput.value.trim();

  if (!name) {
    document.getElementById('create-error').textContent = 'Server name is required';
    return;
  }

  try {
    const response = await axios.post(`${BACKEND_URL}/api/servers`, { name, description }, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (response.data.success) {
      closeModal('create-server-modal');
      fetchServers();
    }
  } catch (error) {
    document.getElementById('create-error').textContent = error.response?.data?.error || 'Create failed';
  }
}

async function joinServer() {
  const token = localStorage.getItem('authToken');
  const inviteCode = document.getElementById('invite-code').value;

  if (!inviteCode) {
    document.getElementById('join-error').textContent = 'Invite code is required';
    return;
  }

  try {
    const response = await axios.post(`${BACKEND_URL}/api/servers/join/${inviteCode}`, {}, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (response.data.success) {
      closeModal('join-invite-modal');
      fetchServers();
    }
  } catch (error) {
    document.getElementById('join-error').textContent = error.response?.data?.error || 'Join failed';
  }
}

async function showServerContextMenu(event, serverId) {
  event.preventDefault();

  const menu = document.createElement('div');
  menu.style.position = 'absolute';
  menu.style.backgroundColor = '#2f3136';
  menu.style.border = '1px solid #202225';
  menu.style.borderRadius = '4px';
  menu.style.padding = '5px 0';
  menu.style.zIndex = '1000';
  menu.style.left = `${event.pageX}px`;
  menu.style.top = `${event.pageY}px`;

  const token = localStorage.getItem('authToken');
  const response = await axios.get(`${BACKEND_URL}/api/servers/${serverId}/invite`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (response.data.success) {
    const inviteItem = document.createElement('div');
    inviteItem.textContent = `Invite Code: ${response.data.inviteCode}`;
    inviteItem.style.padding = '5px 15px';
    inviteItem.style.cursor = 'default';
    menu.appendChild(inviteItem);

    const regenerateItem = document.createElement('div');
    regenerateItem.textContent = 'Regenerate Invite';
    regenerateItem.style.padding = '5px 15px';
    regenerateItem.style.cursor = 'pointer';
    regenerateItem.addEventListener('click', async () => {
      const regenResponse = await axios.post(`${BACKEND_URL}/api/servers/${serverId}/invite/regenerate`, {}, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (regenResponse.data.success) {
        const newInviteCode = regenResponse.data.newInviteCode;
        inviteItem.textContent = `Invite Code: ${newInviteCode}`;
        window.focus();
        setTimeout(() => {
          navigator.clipboard.writeText(newInviteCode).then(() => {
            alert(`New invite code generated and copied to clipboard: ${newInviteCode}`);
          }, (err) => {
            console.error('Clipboard error:', err);
            alert(`New invite code generated: ${newInviteCode} (Copy failed: ${err.message})`);
          });
        }, 100);
      }
    });
    menu.appendChild(regenerateItem);
  }

  document.body.appendChild(menu);

  const closeMenu = (e) => {
    if (!menu.contains(e.target)) {
      menu.remove();
      document.removeEventListener('click', closeMenu);
    }
  };
  document.addEventListener('click', closeMenu);
}

function closeModal(modalId) {
  document.getElementById(modalId).style.display = 'none';
}

function showEditChannelModal(channel) {
  document.getElementById('edit-channel-name').value = channel.name || '';
  document.getElementById('edit-channel-description').value = channel.description || '';
  document.getElementById('edit-channel-topic').value = channel.topic || '';
  document.getElementById('edit-channel-type').value = channel.type || 'text';
  document.getElementById('edit-channel-modal').style.display = 'flex';
}

async function updateChannel(channelId) {
  const token = localStorage.getItem('authToken');
  const name = document.getElementById('edit-channel-name').value.trim();
  const description = document.getElementById('edit-channel-description').value.trim();
  const topic = document.getElementById('edit-channel-topic').value.trim();
  const type = document.getElementById('edit-channel-type').value;

  if (!name) {
    document.getElementById('edit-error').textContent = 'Channel name is required';
    return;
  }

  try {
    const response = await axios.put(`${BACKEND_URL}/api/servers/${selectedServerId}/channels/${channelId}`, { name, topic }, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (response.data.success) {
      closeModal('edit-channel-modal');
      fetchChannels();
    }
  } catch (error) {
    document.getElementById('edit-error').textContent = error.response?.data?.error || 'Update failed';
  }
}

function showDeleteChannelModal(channel) {
  selectedChannelId = channel._id;
  document.getElementById('delete-channel-modal').style.display = 'flex';
}

async function confirmDeleteChannel() {
  const token = localStorage.getItem('authToken');
  try {
    const response = await axios.delete(`${BACKEND_URL}/api/servers/${selectedServerId}/channels/${selectedChannelId}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (response.data.success) {
      closeModal('delete-channel-modal');
      fetchChannels();
    }
  } catch (error) {
    document.getElementById('delete-error').textContent = error.response?.data?.error || 'Delete failed';
  }
}

function showCreateChannelModal() {
  document.getElementById('create-channel-name').value = '';
  document.getElementById('create-channel-type').value = 'text';
  document.getElementById('create-channel-topic').value = '';
  document.getElementById('create-channel-modal').style.display = 'flex';
}

async function createChannel() {
  const token = localStorage.getItem('authToken');
  const name = document.getElementById('create-channel-name').value.trim();
  const type = document.getElementById('create-channel-type').value;
  const topic = document.getElementById('create-channel-topic').value.trim();

  if (!name) {
    document.getElementById('create-channel-error').textContent = 'Channel name is required';
    return;
  }

  try {
    const response = await axios.post(`${BACKEND_URL}/api/servers/${selectedServerId}/channels`, { name, type, topic }, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (response.data.success) {
      closeModal('create-channel-modal');
      fetchChannels();
    }
  } catch (error) {
    document.getElementById('create-channel-error').textContent = error.response?.data?.error || 'Create failed';
  }
}

function sendMessage() {
  const content = document.getElementById('message-input')?.value.trim() || '';
  if (!content || !selectedChannelId || !selectedServerId) return;

  const token = localStorage.getItem('authToken');
  const formData = new FormData();
  formData.append('content', content);
  const files = document.getElementById('file-input')?.files || [];
  for (let i = 0; i < files.length; i++) {
    formData.append('files', files[i]);
  }

  axios.post(`${BACKEND_URL}/api/servers/${selectedServerId}/channels/${selectedChannelId}/messages`, formData, {
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'multipart/form-data'
    }
  }).then(response => {
    if (response.data.success) {
      document.getElementById('message-input').value = '';
      document.getElementById('file-input').value = '';
      console.log('Message sent successfully:', response.data);
    }
  }).catch(error => {
    console.error('Send message failed', error.response?.data || error);
    alert(error.response?.data?.error || 'Failed to send message');
  });

  updateSendButtonState();
}

function showTypingIndicator(username) {
  const messagesDiv = document.getElementById('messages');
  let indicator = messagesDiv.querySelector('.typing-indicator');
  if (!indicator) {
    indicator = document.createElement('div');
    indicator.className = 'typing-indicator';
    messagesDiv.appendChild(indicator);
  }
  indicator.textContent = `${username} is typing...`;
}

function hideTypingIndicator() {
  const indicator = document.getElementById('messages').querySelector('.typing-indicator');
  if (indicator) indicator.remove();
}

async function logout() {
  const token = localStorage.getItem('authToken');
  try {
    await axios.post(`${BACKEND_URL}/api/auth/logout`, {}, {
      headers: { Authorization: `Bearer ${token}` }
    });
    localStorage.clear();
    window.location.href = 'login.html';
  } catch (error) {
    console.error('Logout failed', error);
  }
}

function showChannelContextMenu(event, channel) {
  event.preventDefault();

  const menu = document.createElement('div');
  menu.style.position = 'absolute';
  menu.style.backgroundColor = '#2f3136';
  menu.style.border = '1px solid #202225';
  menu.style.borderRadius = '4px';
  menu.style.padding = '5px 0';
  menu.style.zIndex = '1000';
  menu.style.left = `${event.pageX}px`;
  menu.style.top = `${event.pageY}px`;

  const editItem = document.createElement('div');
  editItem.textContent = 'Edit Channel';
  editItem.style.padding = '5px 15px';
  editItem.style.cursor = 'pointer';
  editItem.addEventListener('click', () => {
    console.log('Edit clicked for channel:', channel.name); // Debug log
    showEditChannelModal(channel);
    menu.remove();
  });
  menu.appendChild(editItem);

  const deleteItem = document.createElement('div');
  deleteItem.textContent = 'Delete Channel';
  deleteItem.style.padding = '5px 15px';
  deleteItem.style.cursor = 'pointer';
  deleteItem.addEventListener('click', () => {
    console.log('Delete clicked for channel:', channel.name); // Debug log
    showDeleteChannelModal(channel);
    menu.remove();
  });
  menu.appendChild(deleteItem);

  document.body.appendChild(menu);

  const closeMenu = (e) => {
    if (!menu.contains(e.target)) {
      menu.remove();
      document.removeEventListener('click', closeMenu);
    }
  };
  document.addEventListener('click', closeMenu);
}

function showMessageContextMenu(event, message) {
  event.preventDefault();

  console.log('Message author:', message.author); // Debug log
  const menu = document.createElement('div');
  menu.style.position = 'absolute';
  menu.style.backgroundColor = '#2f3136';
  menu.style.border = '1px solid #202225';
  menu.style.borderRadius = '4px';
  menu.style.padding = '5px 0';
  menu.style.zIndex = '1000';
  menu.style.left = `${event.pageX}px`;
  menu.style.top = `${event.pageY}px`;
  menu.style.color = '#fff'; // Ensure text is visible

  const user = JSON.parse(localStorage.getItem('user'));
  const userId = user ? user._id : null;
  console.log('User ID:', userId); // Debug log

  if (message.author && message.author._id && userId && message.author._id.toString() === userId) {
    // Edit option
    const editItem = document.createElement('div');
    editItem.textContent = 'Edit Message';
    editItem.style.padding = '5px 15px';
    editItem.style.cursor = 'pointer';
    editItem.addEventListener('click', () => {
      showEditMessageModal(message);
      menu.remove();
    });
    menu.appendChild(editItem);

    // Delete option
    const deleteItem = document.createElement('div');
    deleteItem.textContent = 'Delete Message';
    deleteItem.style.padding = '5px 15px';
    deleteItem.style.cursor = 'pointer';
    deleteItem.addEventListener('click', () => {
      if (confirm('Are you sure you want to delete this message?')) {
        deleteMessage(message._id);
      }
      menu.remove();
    });
    menu.appendChild(deleteItem);
  } else {
    console.log('No edit/delete options: Author mismatch or invalid user');
  }

  document.body.appendChild(menu);

  const closeMenu = (e) => {
    if (!menu.contains(e.target)) {
      menu.remove();
      document.removeEventListener('click', closeMenu);
    }
  };
  document.addEventListener('click', closeMenu);
}

async function editMessage(messageId, newContent) {
  const token = localStorage.getItem('authToken');
  try {
    const response = await axios.put(
      `${BACKEND_URL}/api/servers/${selectedServerId}/channels/${selectedChannelId}/messages/${messageId}`,
      { content: newContent },
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!response.data.success) {
      alert(response.data.error || 'Failed to edit message');
    }
  } catch (error) {
    console.error('Edit message failed:', error);
    alert(error.response?.data?.error || 'Failed to edit message');
  }
}

async function deleteMessage(messageId) {
  const token = localStorage.getItem('authToken');
  try {
    const response = await axios.delete(
      `${BACKEND_URL}/api/servers/${selectedServerId}/channels/${selectedChannelId}/messages/${messageId}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!response.data.success) {
      alert(response.data.error || 'Failed to delete message');
    }
  } catch (error) {
    console.error('Delete message failed:', error);
    alert(error.response?.data?.error || 'Failed to delete message');
  }
}

async function fetchUserProfile(token) {
  try {
    const response = await axios.get(`${BACKEND_URL}/api/users/me`, {
      headers: { Authorization: `Bearer ${token}` },
      timeout: 5000 // Add timeout to avoid hanging
    });
    if (response.data.success) {
      localStorage.setItem('user', JSON.stringify(response.data.user));
      updateUserDisplay(response.data.user);
      console.log('User profile fetched successfully:', response.data.user);
    }
  } catch (error) {
    console.error('Fetch user profile failed:', error.message, error.response?.data?.error || 'No response data');
    if (error.code === 'ECONNABORTED') {
      alert('Request timed out. Ensure the backend server is running at http://localhost:3001');
    } else if (error.response?.status === 401) {
      localStorage.clear();
      window.location.href = 'login.html';
    } else {
      alert(error.response?.data?.error || 'Failed to fetch user profile. Check console for details.');
    }
  }
}



function updateUserDisplay(user) {
  const userDisplay = document.getElementById('user-display');
  if (userDisplay) {
    const avatarImg = userDisplay.querySelector('#user-avatar');
    const usernameSpan = userDisplay.querySelector('#username');
    const statusSpan = userDisplay.querySelector('#user-status');

    if (avatarImg && usernameSpan && statusSpan) {
      avatarImg.src = user.avatar || 'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcTy1xykawc-SvbMIj-suZjw2OUmj8mGFvFPrA&s';
      avatarImg.onerror = () => (avatarImg.src = 'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcTy1xykawc-SvbMIj-suZjw2OUmj8mGFvFPrA&s');
      usernameSpan.textContent = user.username;
      usernameSpan.onclick = () => showProfileScreen(user); // Open profile screen on click
      statusSpan.className = `status ${user.status || 'offline'}`;
    } else {
      console.error('Required user display elements not found');
    }
  } else {
    console.error('user-display element not found');
  }
}

function showProfileScreen(user) {
  const profileScreen = document.getElementById('profile-screen');
  const usernameSpan = document.getElementById('profile-username');
  const emailSpan = document.getElementById('profile-email');
  const statusSpan = document.getElementById('profile-status');
  const serversSpan = document.getElementById('profile-servers');
  const joinedSpan = document.getElementById('profile-joined');
  const usernameInput = document.getElementById('profile-username-input');
  const statusSelect = document.getElementById('profile-status-select');
  const errorMsg = document.getElementById('profile-error');

  if (profileScreen && usernameSpan && emailSpan && statusSpan && serversSpan && joinedSpan && usernameInput && statusSelect) {
    usernameSpan.textContent = user.username;
    emailSpan.textContent = user.email;
    statusSpan.textContent = user.status || 'offline';
    serversSpan.textContent = user.servers.length;
    joinedSpan.textContent = new Date(user.createdAt).toLocaleDateString();
    usernameInput.value = user.username;
    statusSelect.value = user.status || 'offline';

    // Add user ID to the profile details
    const userIdSpan = document.createElement('p');
    userIdSpan.innerHTML = `<strong>User ID:</strong> <span id="profile-user-id">${user._id}</span>`;
    const profileDetails = document.getElementById('profile-details');
    if (profileDetails && !profileDetails.querySelector('#profile-user-id')) {
      profileDetails.appendChild(userIdSpan);
    } else if (profileDetails) {
      profileDetails.querySelector('#profile-user-id').textContent = user._id;
    }

    profileScreen.style.display = 'flex';
    errorMsg.style.display = 'none'; // Hide error message initially
  } else {
    console.error('Profile screen elements not found');
  }

  const form = document.getElementById('profile-form');
  if (form) {
    form.onsubmit = async (e) => {
      e.preventDefault();
      const formData = new FormData(form);
      const token = localStorage.getItem('authToken');
      try {
        const response = await axios.put(`${BACKEND_URL}/api/users/me`, formData, {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'multipart/form-data'
          }
        });
        if (response.data.success) {
          alert('Profile updated successfully');
          closeProfileScreen();
          await fetchUserProfile(token); // Refresh user data
        }
      } catch (error) {
        console.error('Update profile failed:', error.message, error.response?.data?.error || 'No response data');
        errorMsg.textContent = error.response?.data?.error || 'Failed to update profile';
        errorMsg.style.display = 'block';
      }
    };
  }
}

function closeProfileScreen() {
  const profileScreen = document.getElementById('profile-screen');
  if (profileScreen) {
    profileScreen.style.display = 'none';
  }
}

// ... (rest of the code remains unchanged, ensure fetchUserProfile calls updateUserDisplay) ...


function showEditMessageModal(message) {
  const modal = document.createElement('div');
  modal.className = 'modal';
  modal.style.display = 'flex';

  const modalContent = document.createElement('div');
  modalContent.className = 'modal-content';

  const closeBtn = document.createElement('span');
  closeBtn.className = 'close';
  closeBtn.textContent = '&times;';
  closeBtn.onclick = () => document.body.removeChild(modal);
  modalContent.appendChild(closeBtn);

  const input = document.createElement('textarea');
  input.className = 'input';
  input.value = message.content;
  input.style.height = '100px';
  input.style.resize = 'vertical';
  modalContent.appendChild(input);

  const saveButton = document.createElement('button');
  saveButton.className = 'button';
  saveButton.textContent = 'Save';
  saveButton.addEventListener('click', () => {
    const newContent = input.value.trim();
    if (newContent && newContent !== message.content) {
      editMessage(message._id, newContent);
    }
    document.body.removeChild(modal);
  });
  modalContent.appendChild(saveButton);

  const cancelButton = document.createElement('button');
  cancelButton.className = 'button';
  cancelButton.textContent = 'Cancel';
  cancelButton.style.marginLeft = '10px';
  cancelButton.addEventListener('click', () => document.body.removeChild(modal));
  modalContent.appendChild(cancelButton);

  modal.appendChild(modalContent);
  document.body.appendChild(modal);
}

async function fetchFriends() {
    const token = localStorage.getItem('authToken');
    try {
      const response = await axios.get(`${BACKEND_URL}/api/users/me/friends`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (response.data.success) {
        displayFriends(response.data.friends);
      }
    } catch (error) {
      console.error('Fetch friends failed', error);
    }
  }

function displayFriends(friends) {
    const friendsList = document.getElementById('friends-list');
    if (friendsList) {
      friendsList.innerHTML = '';
      friends.forEach(friend => {
        const item = document.createElement('div');
        item.className = 'friend-item';
        item.innerHTML = `
          <img class="avatar" src="${friend.avatar || 'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcTy1xykawc-SvbMIj-suZjw2OUmj8mGFvFPrA&s'}" onerror="this.src='https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcTy1xykawc-SvbMIj-suZjw2OUmj8mGFvFPrA&s';">
          <span>${friend.username}</span>
          <span class="status ${friend.status || 'offline'}"></span>
          <button class="action-btn" data-user-id="${friend.id}" onclick="removeFriend('${friend.id}')">Remove</button>
          <button class="action-btn danger" data-user-id="${friend.id}" onclick="blockUser('${friend.id}')">Block</button>
        `;
        friendsList.appendChild(item);
      });
    }
  }

function updateFriendStatus(friendId, status, isOnline) {
  const friendItem = document.querySelector(`.friend-item`);
  if (friendItem) {
    const statusSpan = friendItem.querySelector('.status');
    if (statusSpan) statusSpan.className = `status ${status || 'offline'}`;
  }
}

async function fetchFriendRequests() {
  const token = localStorage.getItem('authToken');
  try {
    const response = await axios.get(`${BACKEND_URL}/api/users/me/friend-requests`, { headers: { Authorization: `Bearer ${token}` } });
    if (response.data.success) {
      displayFriendRequests(response.data.requests);
    }
  } catch (error) {
    console.error('Fetch friend requests failed', error);
  }
}

function displayFriendRequests(requests) {
  const requestsList = document.getElementById('friend-requests');
  requestsList.innerHTML = '';
  requests.forEach(request => {
    const item = document.createElement('div');
    item.className = 'request-item';
    item.innerHTML = `
      <img class="avatar" src="${request.fromUser.avatar || 'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcTy1xykawc-SvbMIj-suZjw2OUmj8mGFvFPrA&s'}" onerror="this.src='https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcTy1xykawc-SvbMIj-suZjw2OUmj8mGFvFPrA&s';">
      <span>${request.fromUser.username}</span>
      <span class="status ${request.fromUser.status || 'offline'}"></span>
      ${request.type === 'incoming' ? `
        <button class="action-btn" onclick="acceptFriendRequest('${request.id}')">Accept</button>
        <button class="action-btn" style="background-color: #f04747;" onclick="declineFriendRequest('${request.id}')">Decline</button>
      ` : '<span>(Pending)</span>'}
    `;
    requestsList.appendChild(item);
  });
}

async function sendFriendRequest() {
  const token = localStorage.getItem('authToken');
  const userId = document.getElementById('friend-id-input').value.trim();
  const errorMsg = document.getElementById('friend-error');
  if (!userId) {
    errorMsg.textContent = 'User ID is required';
    errorMsg.style.display = 'block';
    return;
  }
  try {
    const response = await axios.post(`${BACKEND_URL}/api/users/${userId}/friend-request`, {}, { headers: { Authorization: `Bearer ${token}` } });
    if (response.data.success) {
      alert('Friend request sent successfully');
      closeAddFriendModal();
      await fetchFriends(); // Refresh the friends list
    }
  } catch (error) {
    console.error('Send friend request failed', error);
    errorMsg.textContent = error.response?.data?.error || 'Failed to send friend request';
    errorMsg.style.display = 'block';
  }
}

async function acceptFriendRequest(requestId) {
  const token = localStorage.getItem('authToken');
  try {
    const response = await axios.post(`${BACKEND_URL}/api/users/me/friend-requests/${requestId}/accept`, {}, { headers: { Authorization: `Bearer ${token}` } });
    if (response.data.success) {
      alert('Friend request accepted');
      fetchFriends();
      fetchFriendRequests();
    }
  } catch (error) {
    console.error('Accept friend request failed', error);
  }
}

async function declineFriendRequest(requestId) {
  const token = localStorage.getItem('authToken');
  try {
    const response = await axios.post(`${BACKEND_URL}/api/users/me/friend-requests/${requestId}/decline`, {}, { headers: { Authorization: `Bearer ${token}` } });
    if (response.data.success) {
      alert('Friend request declined');
      fetchFriendRequests();
    }
  } catch (error) {
    console.error('Decline friend request failed', error);
  }
}

async function removeFriend(friendId) {
  const token = localStorage.getItem('authToken');
  try {
    const response = await axios.delete(`${BACKEND_URL}/api/users/me/friends/${friendId}`, { headers: { Authorization: `Bearer ${token}` } });
    if (response.data.success) {
      alert('Friend removed successfully');
      fetchFriends();
    }
  } catch (error) {
    console.error('Remove friend failed', error);
  }
}

function closeAddFriendModal() {
  document.getElementById('add-friend-modal').style.display = 'none';
  document.getElementById('friend-error').style.display = 'none';
}