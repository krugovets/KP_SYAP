const { randomUUID } = require('node:crypto');
const { requireUser } = require('./authRoutes');
const { ApiError, field, imageData, publicUser } = require('./userValidation');

const pageSize = 60;
const messageLength = 1000;

function findCommunity(state, id) {
  const community = state.communities.find((item) => item.id === id);
  if (!community) throw new ApiError(404, 'Сообщество не найдено.');
  return community;
}

function checkCreator(community, userId) {
  if (community.userId !== userId) throw new ApiError(403, 'Управлять сообществом может только его создатель.');
}

function communityMembers(state, communityId) {
  return state.memberships.filter((item) => item.communityId === communityId);
}

function communitySummary(community, memberCount) {
  return { ...community, memberCount };
}

function listCommunities(state) {
  const counts = new Map();
  for (const { communityId } of state.memberships) {
    counts.set(communityId, (counts.get(communityId) || 0) + 1);
  }
  return state.communities.map((item) => communitySummary(item, counts.get(item.id) || 0));
}

function profileCommunities(state, userId) {
  const joined = new Set(state.memberships.filter((item) => item.userId === userId).map((item) => item.communityId));
  const communities = listCommunities(state);
  return {
    createdCommunities: communities.filter((item) => item.userId === userId),
    joinedCommunities: communities.filter((item) => joined.has(item.id)),
  };
}

function communityFields(body) {
  return {
    title: field(body?.title, 'Название', 100),
    description: field(body?.description, 'Описание', 2000),
    topic: field(body?.topic, 'Тематика', 80),
  };
}

function registerSocialRoutes(router, storage) {
  router.get('/communities', async (request, response) => {
    response.json(listCommunities(await storage.read()).reverse());
  });

  router.post('/communities', requireUser, async (request, response) => {
    const fields = communityFields(request.body);
    const image = imageData(request.body?.image);
    const imageUrl = image ? await storage.saveImage(image) : null;
    const community = { id: randomUUID(), userId: request.userId, ...fields, imageUrl };
    try {
      await storage.update((state) => {
        state.communities.push(community);
        state.memberships.push({ communityId: community.id, userId: request.userId });
      });
    } catch (error) {
      if (imageUrl) await storage.removeImage(imageUrl).catch(() => {});
      throw error;
    }
    response.status(201).json(community);
  });

  router.get('/communities/:communityId', async (request, response) => {
    const state = await storage.read();
    const community = findCommunity(state, request.params.communityId);
    const memberships = communityMembers(state, community.id);
    const memberIds = new Set(memberships.map((item) => item.userId));
    response.json({
      ...communitySummary(community, memberships.length),
      creator: publicUser(state.users.find((item) => item.id === community.userId)),
      members: state.users.filter((item) => memberIds.has(item.id)).map(publicUser),
      isMember: memberIds.has(request.userId),
    });
  });

  router.patch('/communities/:communityId', requireUser, async (request, response) => {
    const id = request.params.communityId;
    checkCreator(findCommunity(await storage.read(), id), request.userId);
    const fields = communityFields(request.body);
    const image = imageData(request.body?.image);
    const imageUrl = image ? await storage.saveImage(image) : null;
    let result;
    try {
      result = await storage.update((state) => {
        const community = findCommunity(state, id);
        checkCreator(community, request.userId);
        const previousImage = community.imageUrl;
        Object.assign(community, fields);
        if (imageUrl || request.body?.removeImage === true) community.imageUrl = imageUrl;
        return { community, previousImage };
      });
    } catch (error) {
      if (imageUrl) await storage.removeImage(imageUrl).catch(() => {});
      throw error;
    }
    if (result.previousImage && result.previousImage !== result.community.imageUrl) {
      await storage.removeImage(result.previousImage).catch(() => {});
    }
    response.json(result.community);
  });

  router.delete('/communities/:communityId', requireUser, async (request, response) => {
    const community = await storage.update((state) => {
      const current = findCommunity(state, request.params.communityId);
      checkCreator(current, request.userId);
      state.communities = state.communities.filter((item) => item.id !== current.id);
      state.memberships = state.memberships.filter((item) => item.communityId !== current.id);
      state.messages = state.messages.filter((item) => item.communityId !== current.id);
      return current;
    });
    if (community.imageUrl) await storage.removeImage(community.imageUrl).catch(() => {});
    response.json({ ok: true });
  });

  for (const method of ['put', 'delete']) {
    router[method]('/communities/:communityId/membership', requireUser, async (request, response) => {
      await storage.update((state) => {
        const community = findCommunity(state, request.params.communityId);
        const index = state.memberships.findIndex((item) => item.communityId === community.id && item.userId === request.userId);
        if (method === 'put' && index === -1) {
          state.memberships.push({ communityId: community.id, userId: request.userId });
        }
        if (method === 'delete' && index !== -1) state.memberships.splice(index, 1);
      });
      response.json({ ok: true });
    });
  }

  for (const route of ['/chat/messages', '/communities/:communityId/messages']) {
    router.get(route, async (request, response) => {
      const state = await storage.read();
      const communityId = request.params.communityId || null;
      if (communityId) findCommunity(state, communityId);
      const messages = state.messages.filter((item) => item.communityId === communityId);
      const floor = Number(request.query.from);
      let start = Math.max(0, messages.length - pageSize);
      // Фиксированная нижняя граница не сдвигает открытую историю при появлении новых сообщений.
      if (Number.isSafeInteger(floor) && floor > 0) {
        start = messages.findIndex((item) => item.sequence >= floor);
        if (start === -1) start = messages.length;
        if (request.query.older === '1') start = Math.max(0, start - pageSize);
      }
      const authors = new Map(state.users.map((user) => [user.id, publicUser(user)]));
      const batch = messages.slice(start);
      const from = batch[0]?.sequence || (Number.isSafeInteger(floor) && floor > 0 ? floor : null);
      response.set('Cache-Control', 'no-store').json({
        messages: batch.map((item) => ({ ...item, author: authors.get(item.userId) })),
        from,
        hasOlder: start > 0,
      });
    });

    router.post(route, requireUser, async (request, response) => {
      const text = field(request.body?.text, 'Сообщение', messageLength);
      const communityId = request.params.communityId || null;
      const message = await storage.update((state) => {
        if (communityId) {
          findCommunity(state, communityId);
          if (!communityMembers(state, communityId).some((item) => item.userId === request.userId)) {
            throw new ApiError(403, 'Вступите в сообщество, чтобы писать в обсуждении.');
          }
        }
        state.messageSequence += 1;
        const item = {
          id: randomUUID(), sequence: state.messageSequence, userId: request.userId,
          communityId, text, createdAt: new Date().toISOString(),
        };
        state.messages.push(item);
        return item;
      });
      response.status(201).json(message);
    });

    router.delete(route + '/:messageId', requireUser, async (request, response) => {
      await storage.update((state) => {
        const communityId = request.params.communityId || null;
        if (communityId) findCommunity(state, communityId);
        const index = state.messages.findIndex((item) =>
          item.id === request.params.messageId && item.communityId === communityId);
        if (index === -1) throw new ApiError(404, 'Сообщение не найдено.');
        if (state.messages[index].userId !== request.userId) {
          throw new ApiError(403, 'Удалить сообщение может только его автор.');
        }
        state.messages.splice(index, 1);
      });
      response.json({ ok: true });
    });
  }
}

module.exports = { profileCommunities, registerSocialRoutes };
